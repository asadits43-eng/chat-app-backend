const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const cors = require('cors');

const app = express();
app.use(cors()); // Enable CORS for Express

const server = http.createServer(app);

// Configure Socket.io
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

app.use(express.static(__dirname));

// Data Structures
let users = {}; // { socketId: { username, room, server, avatar } }
let servers = {
    'Global': {
        name: 'Global Community',
        channels: ['General', 'Tech Talk', 'Random', 'Support'],
        icon: 'https://via.placeholder.com/50?text=G'
    }
};
let friends = {}; // { 'user1': ['user2', 'user3'] }
let friendRequests = {}; // { 'toUser': [{ from: 'user1', status: 'pending' }] }

io.on('connection', (socket) => {
    console.log('A user connected:', socket.id);

    // Initial data
    socket.emit('serverList', servers);

    // --- User & Room Management ---

    socket.on('joinServer', ({ username, serverId, avatar }) => {
        if (!serverId || !servers[serverId]) serverId = 'Global';

        users[socket.id] = {
            username,
            server: serverId,
            room: servers[serverId].channels[0],
            avatar: avatar || 'https://via.placeholder.com/150'
        };

        const user = users[socket.id];
        socket.join(user.room);

        socket.emit('channelList', servers[serverId].channels);

        // Send friend data
        sendFriendList(socket);
        sendPendingRequests(socket);

        // Welcome
        socket.emit('message', {
            user: 'System',
            text: `Welcome to ${servers[serverId].name} #${user.room}, ${username}!`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        });

        // Broadcast join
        socket.broadcast.to(user.room).emit('message', {
            user: 'System',
            text: `${username} has joined.`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        });

        updateUserCount(user.room);
        updateUserList(serverId);
    });

    socket.on('joinChannel', (channelName) => {
        const user = users[socket.id];
        if (!user) return;

        const oldRoom = user.room;
        socket.leave(oldRoom);

        user.room = channelName;
        socket.join(channelName);

        socket.emit('message', {
            user: 'System',
            text: `Joined #${channelName}`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        });

        updateUserCount(oldRoom);
        updateUserCount(channelName);
    });

    socket.on('createServer', (serverName) => {
        const id = 'server-' + Date.now();
        servers[id] = {
            name: serverName,
            channels: ['General'],
            icon: `https://via.placeholder.com/50?text=${serverName.charAt(0).toUpperCase()}`
        };
        io.emit('serverList', servers);
    });

    // --- Friend Requests & Settings ---

    socket.on('updateProfile', ({ avatar }) => {
        const user = users[socket.id];
        if (user) {
            user.avatar = avatar;
        }
    });

    socket.on('sendFriendRequest', (targetUsername) => {
        const user = users[socket.id];
        if (!user || user.username === targetUsername) return;

        // Check if already friends
        if (friends[user.username] && friends[user.username].includes(targetUsername)) {
            socket.emit('error', 'Already friends!');
            return;
        }

        if (!friendRequests[targetUsername]) friendRequests[targetUsername] = [];

        // Check if pending
        if (friendRequests[targetUsername].find(r => r.from === user.username)) {
            socket.emit('error', 'Request already sent!');
            return;
        }

        friendRequests[targetUsername].push({ from: user.username, status: 'pending' });

        // Notify target if online
        const targetSocketId = Object.keys(users).find(id => users[id].username === targetUsername);
        if (targetSocketId) {
            const targetSocket = io.sockets.sockets.get(targetSocketId);
            sendPendingRequests(targetSocket);
            targetSocket.emit('notification', `New friend request from ${user.username}`);
        }

        socket.emit('success', `Request sent to ${targetUsername}`);
    });

    socket.on('respondFriendRequest', ({ from, accept }) => {
        const user = users[socket.id];
        if (!user) return;

        // Remove from pending
        if (friendRequests[user.username]) {
            friendRequests[user.username] = friendRequests[user.username].filter(r => r.from !== from);
        }

        if (accept) {
            // Add to friends list (bidirectional)
            if (!friends[user.username]) friends[user.username] = [];
            if (!friends[from]) friends[from] = [];

            if (!friends[user.username].includes(from)) friends[user.username].push(from);
            if (!friends[from].includes(user.username)) friends[from].push(user.username);

            // Notify both
            sendFriendList(socket);

            const targetSocketId = Object.keys(users).find(id => users[id].username === from);
            if (targetSocketId) {
                const targetSocket = io.sockets.sockets.get(targetSocketId);
                sendFriendList(targetSocket);
                targetSocket.emit('notification', `${user.username} accepted your friend request!`);
            }
        }

        sendPendingRequests(socket);
    });

    // --- Messaging ---

    socket.on('chatMessage', (msg) => {
        const user = users[socket.id];
        if (user) {
            io.to(user.room).emit('message', {
                user: user.username,
                text: msg,
                avatar: user.avatar,
                timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            });
        }
    });

    socket.on('typing', (isTyping) => {
        const user = users[socket.id];
        if (user) {
            socket.broadcast.to(user.room).emit('typing', {
                user: user.username,
                isTyping
            });
        }
    });

    // --- Direct Messages ---

    socket.on('startDM', (targetUsername) => {
        const user = users[socket.id];
        if (!user) return;

        const targetSocketId = Object.keys(users).find(id => users[id].username === targetUsername);

        if (targetSocketId) {
            const dmRoomId = [user.username, targetUsername].sort().join('-');

            socket.join(dmRoomId);
            const targetSocket = io.sockets.sockets.get(targetSocketId);
            if (targetSocket) targetSocket.join(dmRoomId);

            socket.emit('dmStarted', { room: dmRoomId, with: targetUsername });
            io.to(targetSocketId).emit('dmStarted', { room: dmRoomId, with: user.username });
        } else {
            socket.emit('error', 'User offline. Add as friend to DM when online!');
        }
    });

    socket.on('dmMessage', ({ room, msg }) => {
        const user = users[socket.id];
        if (user) {
            io.to(room).emit('message', {
                user: user.username,
                text: msg,
                avatar: user.avatar,
                timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                isDM: true
            });
        }
    });

    // --- Voice Chat ---
    socket.on('voice-join', (roomId) => {
        const user = users[socket.id];
        if (user) socket.broadcast.to(roomId).emit('voice-user-joined', socket.id);
    });

    socket.on('voice-offer', ({ offer, target }) => io.to(target).emit('voice-offer', { offer, sender: socket.id }));
    socket.on('voice-answer', ({ answer, target }) => io.to(target).emit('voice-answer', { answer, sender: socket.id }));
    socket.on('voice-candidate', ({ candidate, target }) => io.to(target).emit('voice-candidate', { candidate, sender: socket.id }));
    socket.on('voice-leave', (roomId) => socket.broadcast.to(roomId).emit('voice-user-left', socket.id));

    // --- Disconnect ---
    socket.on('disconnect', () => {
        const user = users[socket.id];
        if (user) {
            io.to(user.room).emit('message', {
                user: 'System',
                text: `${user.username} has left.`,
                timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            });
            delete users[socket.id];
            if (user.room) updateUserCount(user.room);
            if (user.server) updateUserList(user.server);
        }
    });

    // --- Helpers ---

    function updateUserCount(room) {
        const roomUsers = Object.values(users).filter(u => u.room === room);
        io.to(room).emit('roomUsers', { room: room, count: roomUsers.length });
    }

    function updateUserList(serverId) {
        const serverUsers = Object.values(users).filter(u => u.server === serverId).map(u => u.username);
        io.emit('serverUserList', serverUsers);
    }

    function sendFriendList(socket) {
        const user = users[socket.id];
        if (user && friends[user.username]) {
            socket.emit('friendList', friends[user.username]);
        } else {
            socket.emit('friendList', []);
        }
    }

    function sendPendingRequests(socket) {
        const user = users[socket.id];
        if (user && friendRequests[user.username]) {
            socket.emit('pendingRequests', friendRequests[user.username]);
        } else {
            socket.emit('pendingRequests', []);
        }
    }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
