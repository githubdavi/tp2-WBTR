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
const ROOMS = ["Salle A", "Salle B", "Salle C"];

let participants: Participant[] = [];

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
  });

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

const animateur = io.of("/animateur");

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

  socket.emit("animateurConnected");

  socket.on("disconnect", () => {
    console.log("Animateur parti");
  });
});
