const remoteVideo = document.getElementById('remoteVideo');
const statusEl = document.getElementById('status');
const unmuteBtn = document.getElementById('unmuteBtn');

unmuteBtn.addEventListener('click', () => {
  remoteVideo.muted = false;
  remoteVideo.play().catch(() => {});
  unmuteBtn.style.display = 'none';
});

let pc = null;
let ws = null;

// URL is /r/<roomId> — pull the id off the path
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

function setupPeer() {
  pc = new RTCPeerConnection(ICE_CONFIG);

  pc.ontrack = (event) => {
    remoteVideo.srcObject = event.streams[0];
    setStatus('Receiving video ✓');
    // If the incoming stream has an audio track, show the unmute button
    // (video starts muted so autoplay works on every browser).
    const hasAudio = event.streams[0].getAudioTracks().length > 0;
    if (hasAudio && remoteVideo.muted) {
      unmuteBtn.style.display = 'block';
    }
  };

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      ws.send(JSON.stringify({ type: 'ice', candidate: event.candidate }));
    }
  };

  pc.onconnectionstatechange = () => {
    console.log('Peer state:', pc.connectionState);
    if (pc.connectionState === 'failed') setStatus('Connection failed');
  };
}

function connect() {
  const wsUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    ws.send(JSON.stringify({ type: 'role', role: 'receiver', roomId: ROOM_ID }));
    setStatus('Connected to server. Waiting for sender...');
    setupPeer();
  };

  ws.onmessage = async (event) => {
    const msg = JSON.parse(event.data);

    if (msg.type === 'offer') {
      setStatus('Got offer, answering...');
      await pc.setRemoteDescription(msg.sdp);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      ws.send(JSON.stringify({ type: 'answer', sdp: answer }));
    } else if (msg.type === 'ice') {
      try { await pc.addIceCandidate(msg.candidate); } catch (e) { console.warn(e); }
    } else if (msg.type === 'peer-left') {
      setStatus('Sender left. Waiting for a new one...');
      if (pc) pc.close();
      setupPeer();
    }
  };

  ws.onclose = () => setStatus('Disconnected from server');
  ws.onerror = (e) => console.error('WS error', e);
}

connect();
