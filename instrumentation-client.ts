import { initBotId } from 'botid/client/core';

// Vercel BotID: an invisible challenge that marks requests from
// automated browsers. The API routes reject them via checkBotId().
initBotId({
  protect: [
    { path: '/api/run/start', method: 'POST' },
    { path: '/api/run/beat', method: 'POST' },
    { path: '/api/run/end', method: 'POST' },
    { path: '/api/claim', method: 'POST' },
    { path: '/api/profile', method: 'POST' },
    { path: '/api/profile/delete', method: 'POST' },
    { path: '/api/admin/players', method: 'POST' },
    { path: '/api/groups', method: 'POST' },
    { path: '/api/friends', method: 'POST' },
    { path: '/api/logs', method: 'POST' },
    { path: '/api/run/offline', method: 'POST' },
    { path: '/api/run/offline-tokens', method: 'POST' },
    { path: '/api/admin/logs', method: 'POST' },
  ],
});
