// Tiny signaling server: relays SDP offer/answer + ICE candidates
// between one "sender" (camera) and one "receiver" (viewer) per room.
// After signaling, video flows peer-to-peer over WebRTC — not through here.

const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

// Pretty room URLs:
//   /s/<roomId>  -> sender (camera, the friend)
//   /r/<roomId>  -> receiver (viewer, you)
app.get('/s/:roomId', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'sender.html'));
});
app.get('/r/:roomId', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'receiver.html'));
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// roomId -> { sender: ws|null, receiver: ws|null }
const rooms = new Map();

function getRoom(roomId) {
  let room = rooms.get(roomId);
  if (!room) {
    room = { sender: null, receiver: null };
    rooms.set(roomId, room);
  }
  return room;
}

function safeSend(ws, payload) {
  if (ws && ws.readyState === 1) ws.send(payload);
}

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    // Role registration: { type: 'role', role: 'sender'|'receiver', roomId: '...' }
    if (msg.type === 'role') {
      if (!msg.roomId) return;
      const room = getRoom(msg.roomId);
      ws.roomId = msg.roomId;

      if (msg.role === 'sender') {
        room.sender = ws;
        ws.role = 'sender';
        console.log(`[+] Sender joined room ${msg.roomId}`);
        if (room.receiver) {
          safeSend(room.sender, JSON.stringify({ type: 'ready' }));
          safeSend(room.receiver, JSON.stringify({ type: 'ready' }));
        }
      } else if (msg.role === 'receiver') {
        room.receiver = ws;
        ws.role = 'receiver';
        console.log(`[+] Receiver joined room ${msg.roomId}`);
        if (room.sender) {
          safeSend(room.sender, JSON.stringify({ type: 'ready' }));
          safeSend(room.receiver, JSON.stringify({ type: 'ready' }));
        }
      }
      return;
    }

    // Relay offer / answer / ice to the other peer in the same room
    const room = rooms.get(ws.roomId);
    if (!room) return;
    if (ws.role === 'sender') {
      safeSend(room.receiver, raw.toString());
    } else if (ws.role === 'receiver') {
      safeSend(room.sender, raw.toString());
    }
  });

  ws.on('close', () => {
    if (!ws.roomId) return;
    const room = rooms.get(ws.roomId);
    if (!room) return;

    if (ws.role === 'sender') {
      console.log(`[-] Sender left room ${ws.roomId}`);
      room.sender = null;
      safeSend(room.receiver, JSON.stringify({ type: 'peer-left' }));
    } else if (ws.role === 'receiver') {
      console.log(`[-] Receiver left room ${ws.roomId}`);
      room.receiver = null;
      safeSend(room.sender, JSON.stringify({ type: 'peer-left' }));
    }

    // Garbage-collect empty rooms
    if (!room.sender && !room.receiver) {
      rooms.delete(ws.roomId);
    }
  });
});

// Render (and most hosts) inject PORT via env. Fall back to 3000 locally.
const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\nWebRTC signaling server running on port ${PORT}`);
  console.log(`Local landing page:  http://localhost:${PORT}/`);
});
