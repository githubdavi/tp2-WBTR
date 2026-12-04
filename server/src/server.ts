import express from "express";
import cors from "cors";
import { Server } from "socket.io";

const app = express();
app.use(cors());
app.use(express.json());

const PORT = 3001;
const server = app.listen(PORT, () => {
  console.log(`http://localhost:${PORT}`);
});

type Participant = {
  pseudo: string;
  room: string | null;
};
type Poll = {
  id: number;
  room: string;
  question: string;
  choices: string[];
  open: boolean;
};
type Vote = {
  pollId: Poll["id"];
  pseudo: Participant["pseudo"];
  choice: string;
};

const io = new Server(server, {
  cors: { origin: "*" },
});
const animateur = io.of("/animateur");
const ROOMS = ["Salle A", "Salle B", "Salle C"];

let participants: Participant[] = [];
const polls: Poll[] = [];
const votes: Vote[] = [];
let nextPollId = 1;

function getResults(poll: Poll) {
  const results: Record<string, number> = {};
  for (const choice of poll.choices) {
    results[choice] = 0;
  }
  for (const vote of votes) {
    if (vote.pollId === poll.id) {
      results[vote.choice]++;
    }
  }
  return results;
}

function sendRoomList(room: string) {
  const roomList: string[] = [];
  for (const participant of participants) {
    if (participant.room === room) {
      roomList.push(participant.pseudo);
    }
  }
  io.to(room).emit("roomList", roomList);
}

io.use((socket, next) => {
  const pseudo = socket.handshake.auth.pseudo;
  if (typeof pseudo !== "string" || pseudo.trim() === "") {
    next(new Error("Un pseudo est requis"));
    return;
  }

  const cleanPseudo = pseudo.trim();

  const pseudoAlreadyexists = participants.find(
    (participant) => participant.pseudo === cleanPseudo,
  );
  if (pseudoAlreadyexists) {
    next(new Error("Ce pseudo est déjà pris"));
    return;
  }

  socket.data.pseudo = cleanPseudo;
  next();
});

io.on("connection", (socket) => {
  const pseudo: string = socket.data.pseudo;
  const participant: Participant = { pseudo: pseudo, room: null };
  participants.push(participant);
  console.log("Connecté :", pseudo);

  socket.emit("participantConnected", participant);
  socket.emit("rooms", ROOMS);

  socket.on("joinRoom", (room: string, ack: (message: string) => void) => {
    if (!ROOMS.includes(room)) {
      ack("Salle inconnue");
      return;
    }

    if (participant.room === room) {
      ack("Tu es déjà dans cette salle");
      return;
    }

    const oldRoom = participant.room;
    if (oldRoom !== null) {
      socket.leave(oldRoom);
    }

    socket.join(room);
    participant.room = room;
    console.log(pseudo, "rejoint", room);

    ack("Tu es dans : " + room);

    if (oldRoom !== null) {
      sendRoomList(oldRoom);
    }
    sendRoomList(room);

    const openPoll = polls.find((poll) => poll.room === room && poll.open);
    if (openPoll) {
      socket.emit("poll", openPoll, getResults(openPoll));
    }
  });

  socket.on(
    "vote",
    (
      data: { pollId: number; choice: string },
      ack: (message: string) => void,
    ) => {
      const poll = polls.find((poll) => poll.id === data.pollId);
      if (!poll) {
        ack("Sondage inconnu");
        return;
      }

      if (!poll.open) {
        ack("Le sondage est fermé");
        return;
      }

      if (participant.room !== poll.room) {
        ack("Tu n'es pas dans la salle de ce sondage");
        return;
      }

      if (!poll.choices.includes(data.choice)) {
        ack("Choix inconnu");
        return;
      }

      const alreadyVoted = votes.find(
        (vote) => vote.pollId === poll.id && vote.pseudo === pseudo,
      );
      if (alreadyVoted) {
        ack("Tu as déjà voté");
        return;
      }

      votes.push({ pollId: poll.id, pseudo: pseudo, choice: data.choice });
      console.log(pseudo, "a voté", data.choice);

      ack("Vote accepté");

      io.to(poll.room).emit("results", poll, getResults(poll));
      animateur.emit("results", poll, getResults(poll));
    },
  );

  socket.on("disconnect", () => {
    participants = participants.filter((item) => item.pseudo !== pseudo);
    console.log("Participant Parti :", pseudo);

    if (participant.room !== null) {
      sendRoomList(participant.room);
    }
  });
});

//COTE ANIMATEUR

const TOKEN_ANIMATEUR = process.env.TOKEN_ANIMATEUR;

animateur.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (typeof token !== "string" || token !== TOKEN_ANIMATEUR) {
    next(new Error("Token invalide"));
    return;
  }

  next();
});

animateur.on("connection", (socket) => {
  console.log("Animateur connecté");

  socket.emit("animateurConnected", ROOMS);

  for (const poll of polls) {
    socket.emit("results", poll, getResults(poll));
  }

  socket.on(
    "openPoll",
    (
      data: { room: string; question: string; choices: string[] },
      ack: (message: string) => void,
    ) => {
      if (!ROOMS.includes(data.room)) {
        ack("Salle inconnue");
        return;
      }

      if (typeof data.question !== "string" || data.question.trim() === "") {
        ack("La question est vide");
        return;
      }

      if (
        !Array.isArray(data.choices) ||
        data.choices.length < 2 ||
        data.choices.length > 4
      ) {
        ack("Il faut entre 2 et 4 choix");
        return;
      }

      for (const choice of data.choices) {
        if (typeof choice !== "string" || choice.trim() === "") {
          ack("Un choix est vide");
          return;
        }
      }

      const pollAlreadyOpen = polls.find(
        (poll) => poll.room === data.room && poll.open,
      );
      if (pollAlreadyOpen) {
        ack("Un sondage est déjà ouvert dans cette salle");
        return;
      }

      const poll: Poll = {
        id: nextPollId,
        room: data.room,
        question: data.question.trim(),
        choices: data.choices.map((choice) => choice.trim()),
        open: true,
      };
      nextPollId++;
      polls.push(poll);
      console.log("Sondage ouvert dans", poll.room, ":", poll.question);

      ack("Sondage ouvert dans " + poll.room);

      io.to(poll.room).emit("poll", poll, getResults(poll));
      animateur.emit("results", poll, getResults(poll));
    },
  );

  socket.on("closePoll", (room: string, ack: (message: string) => void) => {
    const poll = polls.find((poll) => poll.room === room && poll.open);
    if (!poll) {
      ack("Aucun sondage ouvert dans cette salle");
      return;
    }

    poll.open = false;
    console.log("Sondage fermé dans", poll.room);

    ack("Sondage fermé dans " + poll.room);

    io.to(poll.room).emit("pollClosed", poll, getResults(poll));
    animateur.emit("results", poll, getResults(poll));
  });

  socket.on("disconnect", () => {
    console.log("Animateur parti");
  });
});
