import { io } from 'socket.io-client';
import { socketOrigin } from './api.js';

const snapshotEvents = ['snapshot', 'position', 'eta', 'completed', 'cancelled'];
const stationEvents = ['arrival', 'departure'];

export function watchJourney(journeyId, handlers, makeSocket = () => io(socketOrigin, { autoConnect: false })) {
  const socket = makeSocket();
  let active = true;
  socket.on('connect', () => {
    handlers.connection('Connected');
    socket.timeout(5000).emit('journey:subscribe', { journeyId }, (error, result) => {
      if (!active || !socket.connected) return;
      if (error || !result?.ok) handlers.error(result?.message || 'The tracking subscription timed out.');
      else handlers.error('');
    });
  });
  socket.on('disconnect', () => handlers.connection('Reconnecting'));
  socket.on('connect_error', () => handlers.connection('Reconnecting'));
  socket.on('tracking:error', data => handlers.error(data.message));
  for (const event of snapshotEvents) socket.on('tracking:' + event, data => {
    if (data.journeyId === journeyId) handlers.snapshot(data);
  });
  for (const event of stationEvents) socket.on('tracking:' + event, data => {
    if (data.journeyId === journeyId) handlers.station(event, data);
  });
  socket.connect();
  return () => {
    active = false;
    if (socket.connected) socket.emit('journey:unsubscribe', { journeyId });
    socket.removeAllListeners();
    socket.disconnect();
  };
}
