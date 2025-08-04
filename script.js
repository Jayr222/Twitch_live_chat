const chatWidget = document.getElementById('chat-widget');
const typingIndicator = document.getElementById('typing-indicator');
const connectBtn = document.getElementById('connect-btn');
const usernameInput = document.getElementById('username');

// Preference Toggles
const themeToggle = document.getElementById('theme-toggle');
const avatarToggle = document.getElementById('avatar-toggle');
const soundToggle = document.getElementById('sound-toggle');
const cheerToggle = document.getElementById('cheer-toggle');
const emoteToggle = document.getElementById('emote-toggle');
const filterToggle = document.getElementById('filter-toggle');

let accessToken = null;
let ws = null;

// === Load saved preferences ===
const pref = {
  theme: localStorage.getItem('theme') || 'dark',
  showAvatars: localStorage.getItem('showAvatars') === 'true',
  playSound: localStorage.getItem('playSound') !== 'false',
  showCheers: localStorage.getItem('showCheers') !== 'false',
  parseEmotes: localStorage.getItem('parseEmotes') === 'true',
  filterCommands: localStorage.getItem('filterCommands') !== 'false',
};

if (pref.theme === 'light') document.body.classList.add('light-mode');
themeToggle.checked = pref.theme === 'light';
avatarToggle.checked = pref.showAvatars;
soundToggle.checked = pref.playSound;
cheerToggle.checked = pref.showCheers;
emoteToggle.checked = pref.parseEmotes;
filterToggle.checked = pref.filterCommands;

let settings = {
  colors: {},
  customAvatars: {}
};

fetch('settings.json')
  .then(res => res.json())
  .then(json => {
    settings = json;
    applyRoleStyles();
  });

function applyRoleStyles() {
  const style = document.createElement('style');
  style.id = 'role-styles';
  Object.entries(settings.colors).forEach(([role, color]) => {
    style.innerHTML += `
      .chat-message[data-role="${role}"] .chat-username {
        color: ${color};
      }
    `;
  });
  document.head.appendChild(style);
}

// === Preference Change Handlers ===
themeToggle.addEventListener('change', () => {
  document.body.classList.toggle('light-mode');
  localStorage.setItem('theme', document.body.classList.contains('light-mode') ? 'light' : 'dark');
});
avatarToggle.addEventListener('change', () => localStorage.setItem('showAvatars', avatarToggle.checked));
soundToggle.addEventListener('change', () => localStorage.setItem('playSound', soundToggle.checked));
cheerToggle.addEventListener('change', () => localStorage.setItem('showCheers', cheerToggle.checked));
emoteToggle.addEventListener('change', () => localStorage.setItem('parseEmotes', emoteToggle.checked));
filterToggle.addEventListener('change', () => localStorage.setItem('filterCommands', filterToggle.checked));

// === OAuth ===
function handleAuth() {
  const hash = window.location.hash.substring(1);
  const params = new URLSearchParams(hash);
  if (params.has('access_token')) {
    accessToken = params.get('access_token');
    localStorage.setItem('twitch_token', accessToken);
    window.history.replaceState(null, '', location.pathname);
  } else {
    accessToken = localStorage.getItem('twitch_token');
  }
}
handleAuth();

function connectToChat(username) {
  if (!username) return alert('Enter a channel name.');
  ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');

  ws.onopen = () => {
    ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands twitch.tv/membership');
    ws.send(`PASS oauth:${accessToken}`);
    ws.send(`NICK justinfan${Math.floor(Math.random() * 100000)}`);
    ws.send(`JOIN #${username}`);
  };

  ws.onmessage = (event) => {
    if (event.data.startsWith('PING')) {
      ws.send('PONG :tmi.twitch.tv');
      return;
    }

    const parsed = parseMessage(event.data);
    if (parsed && parsed.message) displayMessage(parsed);
  };

  ws.onerror = () => alert('Connection error. Try again.');
}

function parseMessage(raw) {
  const match = raw.match(/^@(.+?)\s:.*?!(.*?)@.*\.tmi\.twitch\.tv\sPRIVMSG\s#(.*?)\s:(.*)$/);
  if (!match) return null;

  const [_, tagsRaw, username, channel, message] = match;
  const tags = Object.fromEntries(tagsRaw.split(';').map(t => t.split('=')));

  if (pref.filterCommands && message.trim().startsWith('!')) return null;

  const badges = tags.badges || '';
  const role = badges.includes('broadcaster') ? 'broadcaster'
             : badges.includes('moderator') ? 'mod'
             : badges.includes('vip') ? 'vip'
             : badges.includes('subscriber') ? 'sub'
             : 'default';

  return {
    username,
    displayName: tags['display-name'] || username,
    userId: tags['user-id'],
    role,
    message,
    emotes: tags.emotes || '',
    avatarUrl: `https://static-cdn.jtvnw.net/jtv_user_pictures/${tags['user-id']}-profile_image-50x50.png`,
    isCheer: /\bcheer\d+\b/.test(message) || message.includes('bits')
  };
}

function displayMessage({ username, role, message, displayName, avatarUrl, emotes, isCheer }) {
  const container = document.createElement('div');
  container.className = 'chat-message';
  container.dataset.role = role;

  const avatarEl = document.createElement('div');
  avatarEl.className = 'chat-avatar';

  if (pref.showAvatars) {
    const img = document.createElement('img');
    img.src = settings.customAvatars[role] || avatarUrl;
    img.alt = displayName;
    img.onerror = () => { img.remove(); avatarEl.textContent = displayName[0].toUpperCase(); };
    avatarEl.appendChild(img);
  }

  const contentEl = document.createElement('div');
  contentEl.className = 'chat-content';

  const userEl = document.createElement('span');
  userEl.className = 'chat-username';
  userEl.textContent = displayName;

  const msgEl = document.createElement('span');
  msgEl.className = 'chat-message-content';

  if (pref.parseEmotes && emotes && emotes !== '') {
    msgEl.innerHTML = parseEmotes(message, emotes);
  } else {
    msgEl.textContent = message;
  }

  contentEl.appendChild(userEl);
  contentEl.appendChild(msgEl);
  container.appendChild(avatarEl);
  container.appendChild(contentEl);

  if (isCheer && pref.showCheers) {
    const cheerIcon = document.createElement('span');
    cheerIcon.innerHTML = '💎';
    cheerIcon.className = 'cheer-icon';
    msgEl.appendChild(cheerIcon);
  }

  chatWidget.appendChild(container);
  chatWidget.scrollTop = chatWidget.scrollHeight;

  showTyping();
  if (pref.playSound) playSound();
}

function playSound() {
  const audio = new Audio('event-sound.mp3');
  audio.volume = 0.5;
  audio.play();
}

function parseEmotes(message, emotes) {
  const emoteMap = {};
  emotes.split('/').forEach(emote => {
    const [id, positions] = emote.split(':');
    positions?.split(',').forEach(pos => {
      const [start, end] = pos.split('-').map(Number);
      const token = message.slice(start, end + 1);
      emoteMap[token] = `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/1.0`;
    });
  });

  return message.split(' ').map(word =>
    emoteMap[word]
      ? `<img src="${emoteMap[word]}" alt="${word}" style="height: 1em;" />`
      : word
  ).join(' ');
}

// === Connect Button ===
connectBtn.addEventListener('click', () => {
  const username = usernameInput.value.trim().toLowerCase();
  if (!accessToken) {
    const clientId = 'YOUR_TWITCH_CLIENT_ID';
    const scopes = 'chat:read user:read:email';
    const redirectUri = window.location.href.split('#')[0];
    window.location = `https://id.twitch.tv/oauth2/authorize?response_type=token&client_id=${clientId}&redirect_uri=${redirectUri}&scope=${scopes}`;
  } else {
    connectToChat(username);
  }
});

// Typing animation
let typingTimeout;
function showTyping() {
  typingIndicator.innerHTML = 'User is typing<span class="dot">.</span><span class="dot">.</span><span class="dot">.</span>';
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => {
    typingIndicator.textContent = '';
  }, 2000);
}
