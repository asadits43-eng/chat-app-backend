// DOM Elements
const sidebar = document.getElementById('sidebar');
const serverListDiv = document.getElementById('dynamicServers');
const channelListDiv = document.getElementById('channelList');
const dmListDiv = document.getElementById('dmList');
const chatMessages = document.getElementById('chatMessages');
const chatForm = document.getElementById('chatForm');
const messageInput = document.getElementById('messageInput');
const typingIndicator = document.getElementById('typingIndicator');
const chatRoomName = document.getElementById('chatRoomName');
const userCount = document.getElementById('userCount');
const currentUsernameDisplay = document.getElementById('currentUsername');
const userAvatar = document.getElementById('userAvatar');
const userAvatarImg = document.getElementById('userAvatarImg');
const usernameModal = document.getElementById('usernameModal');
const joinForm = document.getElementById('joinForm');
const usernameInput = document.getElementById('usernameInput');
const backendUrlInput = document.getElementById('backendUrlInput');
const createServerForm = document.getElementById('createServerForm');
const serverNameInput = document.getElementById('serverNameInput');
const voicePanel = document.getElementById('voicePanel');
const voiceToggleBtn = document.getElementById('voiceToggleBtn');
const openSidebarBtn = document.getElementById('openSidebar');
const closeSidebarBtn = document.getElementById('closeSidebar');
const sidebarOverlay = document.getElementById('sidebarOverlay');
const friendRequestBadge = document.getElementById('friendRequestBadge');
const tabFriends = document.getElementById('tabFriends');
const tabPending = document.getElementById('tabPending');
const tabAdd = document.getElementById('tabAdd');
const friendsContent = document.getElementById('friendsContent');
const addFriendContent = document.getElementById('addFriendContent');
const addFriendForm = document.getElementById('addFriendForm');
const addFriendInput = document.getElementById('addFriendInput');
const avatarUrlInput = document.getElementById('avatarUrlInput');
const soundToggle = document.getElementById('soundToggle');

// State
let clientSocket;
let username = '';
let currentServerId = 'Global';
let currentChannel = 'General';
let currentRoomId = 'General';
let typingTimeout;
let BACKEND_URL = '';
let localStream;
let peerConnections = {};
let friendList = [];
let pendingRequests = [];
let userSettings = { avatar: '', sound: true, compact: false };
const rtcConfig = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

// Load Settings
const savedSettings = localStorage.getItem('chatSettings');
if (savedSettings) {
    userSettings = JSON.parse(savedSettings);
    if (userSettings.avatar) {
        avatarUrlInput.value = userSettings.avatar;
        updateAvatarDisplay(userSettings.avatar);
    }
    soundToggle.checked = userSettings.sound;
}

joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    username = usernameInput.value.trim();
    const url = backendUrlInput.value.trim();
    if (url) BACKEND_URL = url;
    if (username) {
        initSocket();
        currentUsernameDisplay.textContent = username;
        if (!userSettings.avatar) userAvatar.textContent = username.charAt(0).toUpperCase();
        usernameModal.classList.add('hidden');
    }
});

function initSocket() {
    clientSocket = BACKEND_URL ? io(BACKEND_URL) : io();
    clientSocket.on('connect', () => {
        clientSocket.emit('joinServer', { username, serverId: currentServerId, avatar: userSettings.avatar });
    });
    clientSocket.on('serverList', renderServerList);
    clientSocket.on('channelList', renderChannelList);
    clientSocket.on('serverUserList', () => { });
    clientSocket.on('friendList', (friends) => {
        friendList = friends;
        renderDMList();
    });
    clientSocket.on('pendingRequests', (requests) => {
        pendingRequests = requests;
        updateBadge();
        if (requests.length > 0 && tabPending.classList.contains('bg-white/10')) renderPendingRequests();
    });
    clientSocket.on('notification', (msg) => { showToast(msg); playSound(); });
    clientSocket.on('success', showToast);
    clientSocket.on('error', showToast);
    clientSocket.on('message', (message) => {
        appendMessage(message, message.user === username);
        if (message.user !== username) playSound();
    });
    clientSocket.on('typing', (data) => {
        if (data.isTyping) {
            typingIndicator.textContent = `${data.user} is typing...`;
            typingIndicator.classList.remove('hidden');
            chatMessages.scrollTop = chatMessages.scrollHeight;
        } else {
            typingIndicator.classList.add('hidden');
        }
    });
    clientSocket.on('roomUsers', (data) => userCount.textContent = data.count);
    clientSocket.on('dmStarted', ({ room, with: withUser }) => switchChannel(room, true, withUser));
    clientSocket.on('voice-user-joined', (uid) => createPeerConnection(uid, true));
    clientSocket.on('voice-user-left', (uid) => { if (peerConnections[uid]) { peerConnections[uid].close(); delete peerConnections[uid]; } });
    clientSocket.on('voice-offer', async ({ offer, sender }) => {
        createPeerConnection(sender, false);
        await peerConnections[sender].setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await peerConnections[sender].createAnswer();
        await peerConnections[sender].setLocalDescription(answer);
        clientSocket.emit('voice-answer', { answer, target: sender });
    });
    clientSocket.on('voice-answer', async ({ answer, sender }) => await peerConnections[sender].setRemoteDescription(new RTCSessionDescription(answer)));
    clientSocket.on('voice-candidate', async ({ candidate, sender }) => { if (peerConnections[sender]) await peerConnections[sender].addIceCandidate(new RTCIceCandidate(candidate)); });
}

// Settings
function saveSettings() {
    userSettings.avatar = avatarUrlInput.value.trim();
    userSettings.sound = soundToggle.checked;
    localStorage.setItem('chatSettings', JSON.stringify(userSettings));
    updateAvatarDisplay(userSettings.avatar);
    if (clientSocket) clientSocket.emit('updateProfile', { avatar: userSettings.avatar });
    showToast('Settings Saved!');
    document.getElementById('settingsModal').classList.add('hidden');
}

function updateAvatarDisplay(url) {
    if (url) {
        userAvatarImg.src = url;
        userAvatarImg.classList.remove('hidden');
        userAvatar.classList.add('hidden');
    } else {
        userAvatarImg.classList.add('hidden');
        userAvatar.classList.remove('hidden');
    }
}

function playSound() {
    if (!userSettings.sound) return;
    const audio = new Audio('https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3');
    audio.volume = 0.5;
    audio.play().catch(e => console.log('Audio play failed', e));
}

function showToast(msg) {
    document.getElementById('toastMessage').textContent = msg;
    const t = document.getElementById('toast');
    t.classList.remove('translate-y-20', 'opacity-0');
    setTimeout(() => t.classList.add('translate-y-20', 'opacity-0'), 3000);
}

// Friends UI
tabFriends.addEventListener('click', () => switchFriendTab('friends'));
tabPending.addEventListener('click', () => switchFriendTab('pending'));
tabAdd.addEventListener('click', () => switchFriendTab('add'));

function switchFriendTab(tab) {
    [tabFriends, tabPending, tabAdd].forEach(t => t.classList.remove('bg-white/10', 'bg-green-600/30'));
    tabFriends.classList.add('hover:bg-white/5');
    tabPending.classList.add('hover:bg-white/5');
    tabAdd.classList.add('text-green-400', 'hover:bg-green-600/30');
    friendsContent.classList.remove('hidden');
    addFriendContent.classList.add('hidden');
    if (tab === 'friends') {
        tabFriends.classList.add('bg-white/10');
        renderFriendList();
    } else if (tab === 'pending') {
        tabPending.classList.add('bg-white/10');
        renderPendingRequests();
    } else {
        tabAdd.classList.add('bg-green-600/30');
        friendsContent.classList.add('hidden');
        addFriendContent.classList.remove('hidden');
    }
}

addFriendForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const target = addFriendInput.value.trim();
    if (target) {
        clientSocket.emit('sendFriendRequest', target);
        addFriendInput.value = '';
    }
});

function renderFriendList() {
    friendsContent.innerHTML = '';
    friendList.forEach(f => {
        const div = document.createElement('div');
        div.className = 'flex items-center justify-between p-2 hover:bg-white/5 rounded';
        div.innerHTML = `<span>${f}</span>`;
        const btn = document.createElement('button');
        btn.className = 'text-xs bg-gray-700 hover:bg-gray-600 px-2 py-1 rounded';
        btn.textContent = 'Message';
        btn.onclick = () => {
            clientSocket.emit('startDM', f);
            document.getElementById('friendsModal').classList.add('hidden');
        };
        div.appendChild(btn);
        friendsContent.appendChild(div);
    });
    if (friendList.length === 0) friendsContent.innerHTML = '<div class="text-center text-gray-500 text-sm mt-4">No friends yet.</div>';
}

function renderPendingRequests() {
    friendsContent.innerHTML = '';
    pendingRequests.forEach(req => {
        const div = document.createElement('div');
        div.className = 'flex items-center justify-between p-2 hover:bg-white/5 rounded border border-white/5';
        div.innerHTML = `
            <div class="flex flex-col">
                <span class="font-bold text-sm">${req.from}</span>
                <span class="text-[10px] text-gray-400">Incoming Request</span>
            </div>
            <div class="flex gap-2">
                <button class="bg-green-600 hover:bg-green-500 p-1 rounded" onclick="respondRequest('${req.from}', true)"><i data-lucide="check" class="w-4 h-4"></i></button>
                <button class="bg-red-600 hover:bg-red-500 p-1 rounded" onclick="respondRequest('${req.from}', false)"><i data-lucide="x" class="w-4 h-4"></i></button>
            </div>
        `;
        friendsContent.appendChild(div);
    });
    lucide.createIcons();
    if (pendingRequests.length === 0) friendsContent.innerHTML = '<div class="text-center text-gray-500 text-sm mt-4">No pending requests.</div>';
}

window.respondRequest = function (from, accept) {
    clientSocket.emit('respondFriendRequest', { from, accept });
}

function updateBadge() {
    if (pendingRequests.length > 0) {
        friendRequestBadge.classList.remove('hidden');
        friendRequestBadge.textContent = pendingRequests.length;
    } else {
        friendRequestBadge.classList.add('hidden');
    }
}

function renderDMList() {
    dmListDiv.innerHTML = '';
    friendList.forEach(f => {
        const dmRoomId = [username, f].sort().join('-');
        addDMToList(f, dmRoomId);
    });
}

// Standard UI
openSidebarBtn.addEventListener('click', () => { sidebar.classList.remove('-translate-x-full'); sidebarOverlay.classList.remove('hidden'); });
closeSidebarBtn.addEventListener('click', closeSidebar);
sidebarOverlay.addEventListener('click', closeSidebar);
function closeSidebar() { sidebar.classList.add('-translate-x-full'); sidebarOverlay.classList.add('hidden'); }

createServerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (serverNameInput.value.trim() && clientSocket) {
        clientSocket.emit('createServer', serverNameInput.value.trim());
        document.getElementById('createServerModal').classList.add('hidden');
        serverNameInput.value = '';
    }
});

chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const msg = messageInput.value.trim();
    if (msg) {
        if (currentRoomId.includes('-') && currentRoomId !== 'General') {
            clientSocket.emit('dmMessage', { room: currentRoomId, msg });
        } else {
            clientSocket.emit('chatMessage', msg);
        }
        messageInput.value = '';
        messageInput.focus();
    }
});

messageInput.addEventListener('input', () => {
    clientSocket.emit('typing', true);
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => { clientSocket.emit('typing', false); }, 1000);
});

function renderServerList(servers) {
    serverListDiv.innerHTML = '';
    Object.entries(servers).forEach(([id, server]) => {
        if (id === 'Global') return;
        const div = document.createElement('div');
        div.className = 'relative group';
        div.innerHTML = `
            <div class="absolute left-0 top-0 bottom-0 w-1 bg-white rounded-r my-auto h-0 transition-all duration-200 group-hover:h-5 ${currentServerId === id ? 'h-8' : ''}"></div>
            <button class="server-icon w-12 h-12 bg-gray-700 rounded-[50%] flex items-center justify-center overflow-hidden transition-all duration-200 ${currentServerId === id ? 'active-server' : ''}" onclick="switchServer('${id}')" title="${server.name}">
                ${server.icon ? `<img src="${server.icon}" class="w-full h-full object-cover">` : `<span class="text-sm font-bold text-white">${server.name.substring(0, 2)}</span>`}
            </button>
        `;
        serverListDiv.appendChild(div);
    });
}

function renderChannelList(channels) {
    channelListDiv.innerHTML = '';
    channels.forEach(channel => {
        const div = document.createElement('div');
        div.className = `px-2 py-1 rounded cursor-pointer hover:bg-white/10 flex items-center gap-2 text-gray-400 hover:text-gray-200 transition-colors ${currentChannel === channel && !currentRoomId.includes('-') ? 'bg-white/10 text-white' : ''}`;
        div.innerHTML = `<i data-lucide="hash" class="w-4 h-4"></i> <span>${channel}</span>`;
        div.onclick = () => switchChannel(channel);
        channelListDiv.appendChild(div);
    });
    lucide.createIcons();
}

function addDMToList(withUser, roomId) {
    const existing = Array.from(dmListDiv.children).find(c => c.dataset.room === roomId);
    if (existing) return;
    const div = document.createElement('div');
    div.dataset.room = roomId;
    div.className = `px-2 py-1 rounded cursor-pointer hover:bg-white/10 flex items-center gap-2 text-gray-400 hover:text-gray-200 transition-colors`;
    div.innerHTML = `
        <div class="w-4 h-4 rounded-full bg-gray-500 flex items-center justify-center text-[10px] text-white font-bold">${withUser.charAt(0).toUpperCase()}</div>
        <span>${withUser}</span>
    `;
    div.onclick = () => switchChannel(roomId, true, withUser);
    dmListDiv.appendChild(div);
}

window.switchServer = function (serverId) {
    currentServerId = serverId;
    chatMessages.innerHTML = '';
    dmListDiv.innerHTML = '';
    document.querySelectorAll('.server-icon').forEach(el => el.classList.remove('active-server'));
    const globalBtn = document.querySelector(`button[data-id="Global"]`);
    if (serverId === 'Global' && globalBtn) globalBtn.classList.add('active-server');
    clientSocket.emit('joinServer', { username, serverId, avatar: userSettings.avatar });
}

function switchChannel(channelOrRoomId, isDM = false, dmUser = null) {
    if (!isDM) {
        currentChannel = channelOrRoomId;
        currentRoomId = channelOrRoomId;
        chatRoomName.textContent = `#${channelOrRoomId}`;
        clientSocket.emit('joinChannel', channelOrRoomId);
    } else {
        currentRoomId = channelOrRoomId;
        chatRoomName.textContent = `@${dmUser}`;
    }
    chatMessages.innerHTML = '';
    Array.from(channelListDiv.children).forEach(c => {
        if (c.innerText.includes(channelOrRoomId) && !isDM) c.classList.add('bg-white/10', 'text-white');
        else c.classList.remove('bg-white/10', 'text-white');
    });
    if (window.innerWidth < 768) closeSidebar();
}

function appendMessage(message, isMe) {
    const div = document.createElement('div');
    div.className = `flex ${isMe ? 'justify-end' : 'justify-start'} message-anim shrink-0 gap-2`;
    if (message.user === 'System') {
        div.className = 'flex justify-center my-2 message-anim shrink-0';
        div.innerHTML = `<span class="bg-white/5 border border-white/5 text-xs px-3 py-1 rounded-full text-gray-400">${message.text}</span>`;
    } else {
        let avatarHtml = '';
        if (!isMe) {
            if (message.avatar) {
                avatarHtml = `<img src="${message.avatar}" class="w-8 h-8 rounded-full object-cover">`;
            } else {
                avatarHtml = `<div class="w-8 h-8 rounded-full bg-gray-600 flex items-center justify-center text-xs">${message.user.charAt(0)}</div>`;
            }
        }
        const bubbleClass = isMe ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white rounded-l-2xl rounded-tr-2xl' : 'bg-white/10 text-gray-200 rounded-r-2xl rounded-tl-2xl';
        div.innerHTML = `
            ${!isMe ? avatarHtml : ''}
            <div class="max-w-[80%] md:max-w-[60%] flex flex-col ${isMe ? 'items-end' : 'items-start'}">
                ${!isMe ? `<span class="text-xs text-gray-400 ml-1 mb-1">${message.user}</span>` : ''}
                <div class="${bubbleClass} px-4 py-2 shadow-sm break-words">${message.text}</div>
                <span class="text-[10px] text-gray-500 mt-1 mx-1">${message.timestamp}</span>
            </div>
        `;
    }
    chatMessages.appendChild(div);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

// Voice
window.joinVoice = async function () {
    try {
        localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        clientSocket.emit('voice-join', currentRoomId);
        voicePanel.classList.remove('hidden');
        voiceToggleBtn.classList.add('text-green-500', 'bg-white/10');
    } catch (err) {
        console.error('Error accessing microphone:', err);
    }
}

window.leaveVoice = function () {
    if (localStream) {
        localStream.getTracks().forEach(track => track.stop());
        localStream = null;
    }
    Object.values(peerConnections).forEach(pc => pc.close());
    peerConnections = {};
    clientSocket.emit('voice-leave', currentRoomId);
    voicePanel.classList.add('hidden');
    voiceToggleBtn.classList.remove('text-green-500', 'bg-white/10');
}

async function createPeerConnection(targetSocketId, isInitiator) {
    const pc = new RTCPeerConnection(rtcConfig);
    peerConnections[targetSocketId] = pc;
    localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
    pc.ontrack = (event) => { const remoteAudio = new Audio(); remoteAudio.srcObject = event.streams[0]; remoteAudio.autoplay = true; };
    pc.onicecandidate = (event) => { if (event.candidate) clientSocket.emit('voice-candidate', { candidate: event.candidate, target: targetSocketId }); };
    if (isInitiator) {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        clientSocket.emit('voice-offer', { offer, target: targetSocketId });
    }
}
