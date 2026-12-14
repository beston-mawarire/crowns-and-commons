// The room: who is in it, which game it plays, and the lobby. The games themselves live in
// king.ts (Kingbreaker) and trade.ts (Trade and Treachery). No networking in here: the
// Durable Object (src/room.ts) feeds messages and alarms in, and sends views out.

import { KING, kingAlarm, kingCheck, kingForce, kingHandle, kingTick, kingView, startKing, type KingState } from "./king";
import { TRADE, startTrade, tradeAlarm, tradeHandle, tradeTick, tradeView, type TradeState } from "./trade";
import { COLORS } from "./util";

export type Mode = "king" | "trade";
export type Phase = "lobby" | "reign" | "trading" | "final";

export interface Player {
  id: string;
  token: string;
  name: string;
  color: string;
  /** A ruler played by the computer (Kingbreaker only). */
  bot: boolean;
  connected: boolean;
}

export interface Room {
  code: string;
  seed: number;
  createdAt: number;
  touchedAt: number;
  match: number;
  phase: Phase;
  hostId: string;
  settings: { mode: Mode; tradeSec?: number; tradeOpen?: boolean; tradeAutoReturn?: boolean; /** Kingbreaker: how many seasons, and how many seconds each (0 for no clock). */ kingRounds?: number; kingTimer?: number };
  trade?: TradeState | null;
  king?: KingState | null;
  players: Player[];
}

export interface Store {
  room: Room;
}

export type NewId = () => string;

const IDLE_MS = 3 * 60 * 60 * 1000;
const modeOf = (room: Room): Mode => (room.settings.mode === "trade" ? "trade" : "king");
const maxPlayers = (room: Room) => (modeOf(room) === "trade" ? TRADE.maxPlayers : KING.maxPlayers);

/**
 * Rooms are stored, and the code moves on. A room left over from a game this site no longer
 * has (or one caught between two games) goes back to its lobby instead of getting stuck.
 */
export function heal(room: Room): Room {
  room.settings.mode = modeOf(room);
  delete (room as { naval?: unknown }).naval;
  if (room.king && !Array.isArray(room.king.map)) room.king = null; // a game begun before Kingbreaker had a map
  const playing = room.phase === "trading" ? !!room.trade : room.phase === "reign" ? !!room.king : room.phase === "final" ? !!(room.trade || room.king) : room.phase === "lobby";
  if (!playing) backToLobby(room);
  for (const p of room.players) p.bot = !!p.bot;
  return room;
}

// ---------------------------------------------------------------- lobby

export function createRoom(code: string, seed: number, now: number, mode: Mode = "king"): Room {
  return { code, seed, createdAt: now, touchedAt: now, match: 0, phase: "lobby", hostId: "", settings: { mode }, trade: null, king: null, players: [] };
}

const cleanName = (s: unknown) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 28);
const freeColor = (room: Room) => COLORS.find((c) => !room.players.some((p) => p.color === c.id))?.id ?? COLORS[0].id;

const NAME_WORDS = ["Oak", "Lantern", "Harrow", "Anvil", "Heron", "Thistle", "Quill", "Barley"];
const BOT_NAMES = ["King Aldric", "Queen Maren", "King Osric", "Queen Ysolde", "Duke Roderic", "Lady Brenna"];

/** A newcomer takes a seat, if the game has not started and there is room. */
export function join(room: Room, newId: NewId, name?: string): Player | string {
  if (room.phase !== "lobby") return "This game has already started. Only the players already in it can come back.";
  if (room.players.length >= maxPlayers(room)) return `This room is full (${maxPlayers(room)} players at most).`;
  const word = NAME_WORDS[(room.players.length + room.seed) % NAME_WORDS.length];
  const fallback = modeOf(room) === "trade" ? `The ${word} Party` : `The ${word} Crown`;
  const player: Player = { id: newId(), token: newId(), name: cleanName(name) || fallback, color: freeColor(room), bot: false, connected: true };
  room.players.push(player);
  if (!room.hostId) room.hostId = player.id;
  return player;
}

export const byToken = (room: Room, token: unknown) => (typeof token === "string" ? room.players.find((p) => p.token === token && !p.bot) : undefined);
const byId = (room: Room, id: string) => room.players.find((p) => p.id === id);

/** The host runs the room; if the host has dropped out, anyone still here may. */
function mayHost(room: Room, playerId: string): boolean {
  if (playerId === room.hostId) return true;
  const host = byId(room, room.hostId);
  return !host || !host.connected;
}

// ---------------------------------------------------------------- messages from players

export function handle(store: Store, playerId: string, msg: any, now: number, newId: NewId): string | null {
  const { room } = store;
  const me = byId(room, playerId);
  if (!me) return "You are not seated in this room.";
  room.touchedAt = now;
  const type = typeof msg?.type === "string" ? msg.type : "";

  // Each game handles its own messages.
  if (type.startsWith("t.")) {
    if (room.phase !== "trading" || !room.trade) return null;
    const error = tradeHandle(room.trade, room.players, playerId, msg, now);
    if (room.trade.over) room.phase = "final";
    return error;
  }
  if (type.startsWith("k.")) {
    if (room.phase !== "reign" || !room.king) return null;
    let error: string | null = null;
    if (type === "k.force") {
      if (!mayHost(room, playerId)) return "Only the host can end the season for everyone.";
      kingForce(room.king, room.players, now);
    } else error = kingHandle(room.king, room.players, playerId, msg, now);
    if (room.king.over) room.phase = "final";
    return error;
  }

  switch (type) {
    case "profile": {
      if (room.phase !== "lobby") return "Names and colours are fixed once the game starts.";
      const name = cleanName(msg.name);
      if (name) me.name = name;
      if (typeof msg.color === "string" && COLORS.some((c) => c.id === msg.color)) {
        if (room.players.some((p) => p !== me && p.color === msg.color)) return "Another player is already using that colour.";
        me.color = msg.color;
      }
      return null;
    }
    case "settings": {
      if (room.phase !== "lobby") return "Settings can only change in the lobby.";
      if (!mayHost(room, playerId)) return "Only the host can change the settings.";
      if (TRADE.lengths.includes(msg.tradeSec)) room.settings.tradeSec = msg.tradeSec;
      if (typeof msg.tradeOpen === "boolean") room.settings.tradeOpen = msg.tradeOpen;
      if (typeof msg.tradeAutoReturn === "boolean") room.settings.tradeAutoReturn = msg.tradeAutoReturn;
      if (KING.lengths.includes(msg.kingRounds)) room.settings.kingRounds = msg.kingRounds;
      if (KING.timers.includes(msg.kingTimer)) room.settings.kingTimer = msg.kingTimer;
      return null;
    }
    case "addBot": {
      // A rival crown played by the computer, so one person can try the game alone.
      if (room.phase !== "lobby") return "Rivals can only be added in the lobby.";
      if (modeOf(room) !== "king") return "Only Kingbreaker has computer players.";
      if (!mayHost(room, playerId)) return "Only the host can add computer players.";
      if (room.players.length >= maxPlayers(room)) return `This room is full (${maxPlayers(room)} players at most).`;
      const name = BOT_NAMES.find((n) => !room.players.some((p) => p.name === n)) ?? `Rival ${room.players.length + 1}`;
      room.players.push({ id: newId(), token: newId(), name, color: freeColor(room), bot: true, connected: true });
      return null;
    }
    case "remove": {
      if (room.phase !== "lobby") return "Players can only be removed in the lobby.";
      const target = byId(room, String(msg.id));
      if (!target) return null;
      if (target !== me && !mayHost(room, playerId)) return "Only the host can remove players.";
      room.players = room.players.filter((p) => p !== target);
      if (room.hostId === target.id) room.hostId = room.players.find((p) => !p.bot)?.id ?? "";
      return null;
    }
    case "start": {
      if (room.phase !== "lobby") return "The game has already started.";
      if (!mayHost(room, playerId)) return "Only the host can start the game.";
      const seed = (room.seed + (room.match + 1) * 7919 + (now % 100000)) >>> 0;
      if (modeOf(room) === "trade") {
        if (room.players.length < TRADE.minPlayers) return "Trade and Treachery needs at least three players.";
        room.match++;
        room.trade = startTrade(room.players, room.settings.tradeSec ?? TRADE.defaultLength, seed, now, { open: room.settings.tradeOpen ?? true, autoReturn: room.settings.tradeAutoReturn ?? true });
        room.phase = "trading";
        return null;
      }
      room.match++;
      room.king = startKing(room.players, seed, now, { rounds: room.settings.kingRounds, timerSec: room.settings.kingTimer });
      room.phase = "reign";
      return null;
    }
    case "leave": {
      // In the lobby the seat is given up. Once a game is running the realm or country stays on the
      // board (others may be dealing with it), and the room simply passes to someone who is still here.
      if (room.phase === "lobby") room.players = room.players.filter((p) => p !== me);
      else me.connected = false;
      if (room.hostId === me.id) room.hostId = room.players.find((p) => p !== me && p.connected && !p.bot)?.id ?? room.players.find((p) => p !== me && !p.bot)?.id ?? "";
      // With no people left, the computer players have nobody to play against.
      if (room.phase === "lobby" && !room.players.some((p) => !p.bot)) room.players = [];
      if (room.phase === "reign" && room.king) {
        kingCheck(room.king, room.players, now);
        if (room.king.over) room.phase = "final";
      }
      return null;
    }
    case "newGame": {
      // The host may take everyone back to the lobby at any time, ending the game in progress.
      if (room.phase === "lobby") return null;
      if (!mayHost(room, playerId)) return "Only the host can take everyone back to the lobby.";
      backToLobby(room);
      return null;
    }
    default:
      return "Unknown message.";
  }
}

function backToLobby(room: Room) {
  room.phase = "lobby";
  room.trade = null;
  room.king = null;
}

// ---------------------------------------------------------------- time

/** When the room next needs waking, or null. */
export function nextAlarm(room: Room): number | null {
  if (room.phase === "trading" && room.trade) return tradeAlarm(room.trade);
  if (room.phase === "reign" && room.king) return kingAlarm(room.king) ?? room.touchedAt + IDLE_MS;
  return room.touchedAt + IDLE_MS;
}

/** Called when the alarm goes off. Returns "expire" when the room should be deleted. */
export function onAlarm(store: Store, now: number): "expire" | null {
  const { room } = store;
  heal(room); // never leave a room stuck between two games
  if (room.phase === "trading" && room.trade) {
    tradeTick(room.trade, room.players, now + 100);
    if (room.trade.over) room.phase = "final";
    return null;
  }
  if (room.phase === "reign" && room.king) {
    if (room.king.deadline !== null) {
      kingTick(room.king, room.players, now + 100);
      if (room.king.over) room.phase = "final";
      return null;
    }
    // No clock on the seasons: the alarm can only mean the room has been left alone.
  }
  return now >= room.touchedAt + IDLE_MS - 100 ? "expire" : null;
}

export function setConnected(room: Room, playerId: string, connected: boolean, now = Date.now()) {
  const p = byId(room, playerId);
  if (!p) return;
  p.connected = connected;
  // Kingbreaker waits for everyone who is here, so someone leaving can end the season.
  if (!connected && room.phase === "reign" && room.king) {
    kingCheck(room.king, room.players, now);
    if (room.king.over) room.phase = "final";
  }
}

// ---------------------------------------------------------------- what a browser may see

/** Sent once on connecting: the rules that never change. */
export function welcome(player: Player) {
  return { type: "welcome", you: { id: player.id, token: player.token }, colors: COLORS, tradeRules: TRADE, kingRules: KING };
}

export function view(room: Room, playerId: string, now: number) {
  const me = byId(room, playerId)!;
  return {
    type: "state",
    now,
    code: room.code,
    phase: room.phase,
    hostId: room.hostId,
    settings: room.settings,
    mode: modeOf(room),
    maxPlayers: maxPlayers(room),
    trade: room.trade ? tradeView(room.trade, playerId, now) : null,
    king: room.king ? kingView(room.king, room.players, playerId, now) : null,
    you: { id: me.id, mayHost: mayHost(room, playerId) },
    players: room.players.map((p) => ({ id: p.id, name: p.name, color: p.color, bot: !!p.bot, connected: p.connected })),
  };
}
