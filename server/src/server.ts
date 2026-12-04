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

let participants: Participant[] = [];

io.use((socket, next) => {
  const pseudo = socket.handshake.auth.pseudo;
  if (pseudo.trim() === "") {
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

  socket.emit("ParticipantConnected", participant);

  socket.on("disconnect", () => {
    participants = participants.filter((item) => item.pseudo !== pseudo);
    console.log("Participant Parti :", pseudo);
  });
});
