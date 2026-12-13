import { Server } from 'socket.io';
let io: Server | undefined;
export function setIO(server: Server) { io = server; }
export function emitOwner(ownerId: string, event: string, payload: unknown) { io?.to(`owner:${ownerId}`).emit(event, payload); }
export function emitDevice(deviceId: string, event: string, payload: unknown) { io?.to(`device:${deviceId}`).emit(event, payload); }
