const startBtn = document.getElementById('startBtn');
const localVideo = document.getElementById('localVideo');
const statusEl = document.getElementById('status');

let pc = null;
let ws = null;
let localStream = null;

// URL is /s/<roomId> — pull the id off the path
const ROOM_ID = location.pathname.split('/').filter(Boolean)[1] || '';

const ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject'
    }
  ]
};

function setStatus(text) {
  statusEl.textContent = text;
  console.log('[status]', text);
}

startBtn.addEventListener('click', async () => {
  startBtn.disabled = true;
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });
    localVideo.srcObject = localStream;
    setStatus('Camera ready, connecting to signaling server...');
    connect();
  } catch (err) {
    setStatus('Camera error: ' + err.message);
    startBtn.disabled = false;
  }
});

function connect() {
  const wsUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    ws.send(JSON.stringify({ type: 'role', role: 'sender', roomId: ROOM_ID }));
    setStatus('Connected to server. Waiting for receiver...');
  };

  ws.onmessage = async (event) => {
    const msg = JSON.parse(event.data);

    if (msg.type === 'ready') {
      setStatus('Receiver joined. Starting call...');
      await startCall();
    } else if (msg.type === 'answer') {
      await pc.setRemoteDescription(msg.sdp);
      setStatus('Streaming to receiver ✓');
    } else if (msg.type === 'ice') {
      try { await pc.addIceCandidate(msg.candidate); } catch (e) { console.warn(e); }
    } else if (msg.type === 'peer-left') {
      setStatus('Receiver left. Waiting for a new one...');
      if (pc) { pc.close(); pc = null; }
    }
  };

  ws.onclose = () => setStatus('Disconnected from server');
  ws.onerror = (e) => console.error('WS error', e);
}

async function startCall() {
  pc = new RTCPeerConnection(ICE_CONFIG);

  // Add camera tracks to the peer connection
  localStream.getTracks().forEach(track => pc.addTrack(track, localStream));

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      ws.send(JSON.stringify({ type: 'ice', candidate: event.candidate }));
    }
  };

  pc.onconnectionstatechange = () => {
    console.log('Peer state:', pc.connectionState);
    if (pc.connectionState === 'connected') setStatus('Streaming to receiver ✓');
    if (pc.connectionState === 'failed') setStatus('Connection failed');
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  ws.send(JSON.stringify({ type: 'offer', sdp: offer }));
}
