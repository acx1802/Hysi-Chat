/* ═══════════════════════════════════════════
   HYSI — Frontend Application
   ═══════════════════════════════════════════ */

'use strict';

// ─── STATE ───────────────────────────────────
let username = '';
let ws = null;
let isAtBottom = true;

// ─── STARFIELD ───────────────────────────────
(function initStarfield() {
  const canvas = document.getElementById('starfield');
  const ctx = canvas.getContext('2d');
  let stars = [];

  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    buildStars();
  }

  function buildStars() {
    stars = [];
    const count = Math.floor((canvas.width * canvas.height) / 3000);
    for (let i = 0; i < count; i++) {
      stars.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        r: Math.random() * 1.4 + 0.2,
        alpha: Math.random() * 0.7 + 0.1,
        speed: Math.random() * 0.004 + 0.001,
        phase: Math.random() * Math.PI * 2,
        // occasional colored stars
        hue: Math.random() < 0.15 ? (Math.random() < 0.5 ? '120, 255, 170' : '180, 79, 255') : '255, 255, 255',
      });
    }
  }

  let frame = 0;
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    frame++;
    stars.forEach(s => {
      const twinkle = Math.sin(frame * s.speed + s.phase) * 0.3 + 0.7;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${s.hue}, ${s.alpha * twinkle})`;
      ctx.fill();
    });
    requestAnimationFrame(draw);
  }

  window.addEventListener('resize', resize);
  resize();
  draw();
})();

// ─── UTILS ───────────────────────────────────
function encodeB64(str) {
  try {
    return btoa(unescape(encodeURIComponent(str)));
  } catch {
    return btoa(str);
  }
}

function sanitizeHTML(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function formatTime(ts) {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2800);
}

// ─── SCREEN TRANSITIONS ──────────────────────
function showScreen(id) {
  const screens = document.querySelectorAll('.screen');
  screens.forEach(s => {
    if (s.id === id) {
      s.classList.remove('exit');
      s.classList.add('active');
    } else if (s.classList.contains('active')) {
      s.classList.add('exit');
      setTimeout(() => {
        s.classList.remove('active', 'exit');
      }, 600);
    }
  });
}

// ─── LANDING PAGE ────────────────────────────
const usernameInput = document.getElementById('username-input');
const enterBtn = document.getElementById('enter-btn');

usernameInput.addEventListener('input', () => {
  const val = usernameInput.value.trim();
  enterBtn.disabled = val.length < 1;
});

usernameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !enterBtn.disabled) enterChat();
});

enterBtn.addEventListener('click', enterChat);

function enterChat() {
  const val = usernameInput.value.trim();
  if (!val) return;
  username = val.slice(0, 32);
  document.getElementById('footer-username').textContent = username;
  document.title = `HYSI · ${username}`;
  showScreen('chatroom');
  connectWebSocket();
  setTimeout(() => {
    document.getElementById('msg-input').focus();
  }, 700);
}

// ─── LEAVE ───────────────────────────────────
document.getElementById('leave-btn').addEventListener('click', () => {
  if (ws) { ws.close(); ws = null; }
  document.getElementById('messages').innerHTML = '';
  usernameInput.value = '';
  enterBtn.disabled = true;
  showScreen('landing');
  setTimeout(() => usernameInput.focus(), 700);
});

// ─── WEBSOCKET ───────────────────────────────
function connectWebSocket() {
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  const url = `${protocol}://${location.host}`;

  ws = new WebSocket(url);

  ws.addEventListener('open', () => {
    appendSystem('✦ connected to encrypted channel');
  });

  ws.addEventListener('message', (event) => {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }

    if (data.type === 'history') {
      data.messages.forEach(msg => renderMessage(msg, false));
      scrollToBottom(true);
    } else if (data.type === 'chat') {
      renderMessage(data, true);
    } else if (data.type === 'userCount') {
      updateUserCount(data.count);
    }
  });

  ws.addEventListener('close', () => {
    appendSystem('⚠ connection lost — attempting to reconnect…');
    updateUserCount('—');
    // Auto-reconnect after 3s if still in chat
    if (document.getElementById('chatroom').classList.contains('active')) {
      setTimeout(() => {
        if (!ws || ws.readyState === WebSocket.CLOSED) connectWebSocket();
      }, 3000);
    }
  });

  ws.addEventListener('error', () => {
    appendSystem('⚠ transmission error');
  });
}

// ─── MESSAGES ────────────────────────────────
const messagesList = document.getElementById('messages');
const scrollHint = document.getElementById('scroll-hint');

messagesList.addEventListener('scroll', () => {
  const threshold = 60;
  isAtBottom = messagesList.scrollHeight - messagesList.scrollTop - messagesList.clientHeight < threshold;
  scrollHint.classList.toggle('hidden', isAtBottom);
});

scrollHint.addEventListener('click', () => scrollToBottom(true));

function scrollToBottom(force = false) {
  if (force || isAtBottom) {
    messagesList.scrollTop = messagesList.scrollHeight;
    isAtBottom = true;
    scrollHint.classList.add('hidden');
  }
}

function renderMessage(data, animate) {
  // Remove empty state if present
  const empty = messagesList.querySelector('.empty-state');
  if (empty) empty.remove();

  const isOwn = data.username === username;
  const article = document.createElement('article');
  article.className = `msg ${isOwn ? 'own' : 'other'}`;
  if (!animate) article.style.animationDuration = '0s';

  article.innerHTML = `
    <div class="msg-meta">
      <span class="msg-user">${sanitizeHTML(data.username)}</span>
      <span class="msg-time">${formatTime(data.timestamp)}</span>
    </div>
    <div class="msg-bubble">${sanitizeHTML(data.message)}</div>
  `;

  messagesList.appendChild(article);

  if (isAtBottom || isOwn) scrollToBottom(true);
  else scrollHint.classList.remove('hidden');
}

function appendSystem(text) {
  const div = document.createElement('div');
  div.className = 'msg-system';
  div.textContent = text;
  messagesList.appendChild(div);
  if (isAtBottom) scrollToBottom(true);
}

function showEmptyState() {
  if (messagesList.querySelector('.msg, .msg-system')) return;
  const div = document.createElement('div');
  div.className = 'empty-state';
  div.innerHTML = `
    <div class="empty-icon">🛸</div>
    <p class="empty-text">NO TRANSMISSIONS YET</p>
    <p class="empty-text">BE THE FIRST TO TRANSMIT</p>
  `;
  messagesList.appendChild(div);
}

function updateUserCount(n) {
  document.getElementById('online-count').textContent = n;
  const landing = document.getElementById('online-count-landing');
  if (landing) landing.textContent = n;
}

// ─── SEND MESSAGE ────────────────────────────
const msgInput = document.getElementById('msg-input');
const sendBtn = document.getElementById('send-btn');

msgInput.addEventListener('input', () => {
  sendBtn.disabled = msgInput.value.trim().length === 0;
  // Auto-grow
  msgInput.style.height = 'auto';
  msgInput.style.height = Math.min(msgInput.scrollHeight, 100) + 'px';
});

msgInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    if (!sendBtn.disabled) sendMessage();
  }
});

sendBtn.addEventListener('click', sendMessage);

function sendMessage() {
  const text = msgInput.value.trim();
  if (!text || !ws || ws.readyState !== WebSocket.OPEN) {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      showToast('⚠ not connected to server');
    }
    return;
  }

  // Encode on client side
  const encoded = encodeB64(text);

  ws.send(JSON.stringify({
    type: 'chat',
    username: username,
    message: encoded,
  }));

  msgInput.value = '';
  msgInput.style.height = 'auto';
  sendBtn.disabled = true;
}

// ─── INIT ────────────────────────────────────
window.addEventListener('load', () => {
  showScreen('landing');
  setTimeout(() => {
    usernameInput.focus();
    showEmptyState();
  }, 100);
});
