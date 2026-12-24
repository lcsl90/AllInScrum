import { randomUUID } from 'node:crypto';
import type {
  Card,
  ErrorCode,
  PlayerView,
  ProfileInput,
  ReferenceStory,
  RoundPhase,
  RoundRecord,
  SessionView,
} from '@allinscrum/protocol';
import type { Clock } from './clock.ts';
import { DomainError, throwIfViolated } from './domain-error.ts';
import { parseProfile } from './player-profile.ts';
import { parseReferenceStory } from './reference-story.ts';
import { Round } from './round.ts';

/** Geschätzt wird im Gespräch: Es braucht ein Gegenüber – das darf auch nur zuschauen. */
export const MIN_PLAYERS_PER_ROUND = 2;
export const MIN_ESTIMATORS_PER_ROUND = 1;
export const MAX_SESSION_NAME_LENGTH = 40;
/** Der Verlauf zeigt, was das Team heute geschätzt hat – älteres ist nicht mehr von Belang. */
export const HISTORY_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface SessionSettings {
  /** Schlüssel und Adresse der Session – wer ihn kennt, darf an den Tisch. */
  readonly joinCode: string;
  readonly name: string;
  readonly deck: readonly Card[];
  readonly maxPlayers: number;
  readonly clock: Clock;
}

/**
 * Was einen Neustart des Servers übersteht: der Tisch selbst – ohne Spieler und ohne laufende
 * Runde. Wer wiederkommt, nimmt neu Platz.
 */
export interface SessionSnapshot {
  readonly joinCode: string;
  readonly name: string;
  readonly deck: readonly Card[];
  readonly lastJoinedAt: number;
  readonly roundsPlayed: number;
  readonly history: readonly RoundRecord[];
  readonly referenceStory: ReferenceStory | null;
}

export type RestoreSettings = Pick<SessionSettings, 'maxPlayers' | 'clock'>;

export interface JoinRequest {
  readonly profile: ProfileInput;
  readonly resumeToken?: string | undefined;
}

export interface Membership {
  readonly playerId: string;
  readonly resumeToken: string;
}

export interface PresencePolicy {
  /** So lange darf der Admin getrennt sein, bevor die Rolle automatisch weitergegeben wird. */
  readonly adminHandoverAfterMs: number;
  /** So lange darf ein Spieler getrennt sein, bevor er vom Tisch entfernt wird. */
  readonly removeOfflineAfterMs: number;
}

interface Player {
  readonly id: string;
  /** Geheimnis, mit dem nur dieser Spieler nach einem Reload auf seinen Platz zurückkehrt. */
  readonly resumeToken: string;
  readonly name: string;
  readonly avatar: string | null;
  /** Zeitpunkt der Verbindungstrennung oder null, solange verbunden. */
  offlineSince: number | null;
}

/** Ein Pokertisch: Spieler, Admin-Rolle und die aktuelle Schätzrunde. */
export class Session {
  readonly joinCode: string;
  readonly name: string;
  private readonly deck: readonly Card[];
  private readonly maxPlayers: number;
  private readonly clock: Clock;
  private readonly players = new Map<string, Player>();
  /** Wer nur zuschaut, setzt jede Runde aus – bis er selbst wieder einsteigt. */
  private readonly spectators = new Set<string>();
  private adminId: string | null = null;
  private round: Round | null = null;
  private roundsPlayed = 0;
  /** Ältere Runden – die laufende kommt erst hinzu, wenn die nächste beginnt. */
  private history: RoundRecord[] = [];
  private referenceStory: ReferenceStory | null = null;
  /** Wann zuletzt jemand Platz genommen hat – danach richtet sich, wie lange der Tisch bleibt. */
  private lastJoinedAt: number;

  constructor(settings: SessionSettings) {
    this.joinCode = settings.joinCode;
    this.name = parseSessionName(settings.name);
    this.deck = settings.deck;
    this.maxPlayers = settings.maxPlayers;
    this.clock = settings.clock;
    this.lastJoinedAt = settings.clock();
  }

  /** Baut einen Tisch aus seinem Snapshot wieder auf – leer, bereit für die Rückkehr des Teams. */
  static restore(snapshot: SessionSnapshot, settings: RestoreSettings): Session {
    const { joinCode, name, deck } = snapshot;
    const session = new Session({ joinCode, name, deck, ...settings });
    session.lastJoinedAt = snapshot.lastJoinedAt;
    session.roundsPlayed = snapshot.roundsPlayed;
    session.history = [...snapshot.history];
    session.referenceStory =
      snapshot.referenceStory && parseReferenceStory(snapshot.referenceStory, snapshot.deck);
    return session;
  }

  /** Der Tisch ohne Spieler – die zuletzt aufgedeckte Runde wandert dabei in den Verlauf. */
  toSnapshot(): SessionSnapshot {
    const current = this.round?.record();
    return {
      joinCode: this.joinCode,
      name: this.name,
      deck: this.deck,
      lastJoinedAt: this.lastJoinedAt,
      roundsPlayed: this.roundsPlayed,
      history: current ? [...this.recentHistory(), current] : this.recentHistory(),
      referenceStory: this.referenceStory,
    };
  }

  /** Setzt einen neuen Spieler an den Tisch – oder einen zurückkehrenden auf seinen alten Platz. */
  join(request: JoinRequest): Membership {
    const returning = this.playerByResumeToken(request.resumeToken);
    if (returning) {
      returning.offlineSince = null;
      this.lastJoinedAt = this.clock();
      return membershipOf(returning);
    }
    if (this.players.size >= this.maxPlayers) throw new DomainError('session-full');
    const player: Player = {
      id: randomUUID(),
      resumeToken: randomUUID(),
      ...parseProfile(request.profile),
      offlineSince: null,
    };
    this.players.set(player.id, player);
    this.adminId ??= player.id;
    this.lastJoinedAt = this.clock();
    return membershipOf(player);
  }

  setProfile(playerId: string, profile: ProfileInput): void {
    const player = this.requireMember(playerId);
    this.players.set(playerId, { ...player, ...parseProfile(profile) });
  }

  leave(playerId: string): void {
    this.requireMember(playerId);
    this.vacateSeat(playerId);
  }

  setOnline(playerId: string, online: boolean): void {
    const player = this.players.get(playerId);
    if (!player) return;
    player.offlineSince = online ? null : this.clock();
  }

  /**
   * Setzt die Präsenzregeln durch: Rollenübergabe bei abwesendem Admin.
   * @returns true, wenn sich dadurch etwas am Tisch geändert hat.
   */
  applyPresencePolicy(policy: PresencePolicy): boolean {
    const removedSomeone = this.removePlayersOfflineLongerThan(policy.removeOfflineAfterMs);
    const handedOver = this.handOverAdminIfOfflineLongerThan(policy.adminHandoverAfterMs);
    return removedSomeone || handedOver;
  }

  /** Der Admin nimmt einen Spieler ganz vom Tisch – samt Platz und Karte. */
  removePlayer(by: string, playerId: string): void {
    this.assertAdmin(by);
    this.assertPlayerExists(playerId);
    this.vacateSeat(playerId);
  }

  transferAdmin(by: string, to: string): void {
    this.assertAdmin(by);
    this.assertPlayerExists(to);
    this.adminId = to;
  }

  /** Der Admin legt den Anker der Skala fest – oder entfernt ihn mit null. */
  setReferenceStory(by: string, story: ReferenceStory | null): void {
    this.assertAdmin(by);
    this.referenceStory = story === null ? null : parseReferenceStory(story, this.deck);
  }

  startRound(by: string): void {
    throwIfViolated(this.startRoundViolation(by));
    this.archive(this.round);
    this.roundsPlayed += 1;
    const round = new Round(this.roundsPlayed, this.deck);
    this.spectators.forEach((playerId) => round.ignore(playerId, true));
    this.round = round;
  }

  /** Wer nur moderiert oder zuschaut, nimmt sich selbst aus der Schätzung – und kann jederzeit zurück. */
  setSpectating(playerId: string, spectating: boolean): void {
    this.requireMember(playerId);
    if (spectating) this.spectators.add(playerId);
    else this.spectators.delete(playerId);
    if (this.round?.isVoting) this.round.ignore(playerId, spectating);
  }

  /** Legt eine Karte ab; `null` nimmt die Karte zurück. */
  vote(playerId: string, card: Card | null): void {
    this.requireMember(playerId);
    this.activeRound().vote(playerId, card);
  }

  setUncertain(playerId: string, uncertain: boolean): void {
    this.requireMember(playerId);
    this.activeRound().setUncertain(playerId, uncertain);
  }

  /** Lässt einen Spieler die laufende Runde aussetzen (oder holt ihn zurück). */
  ignore(by: string, playerId: string, ignored: boolean): void {
    this.assertAdmin(by);
    this.assertPlayerExists(playerId);
    if (this.spectators.has(playerId)) throw new DomainError('player-spectating');
    this.activeRound().ignore(playerId, ignored);
  }

  reveal(by: string): void {
    throwIfViolated(this.revealViolation(by));
    this.activeRound().reveal(this.clock());
  }

  /** Verlassen heißt: Niemand hat Platz genommen – weder neu noch auf seinem alten Platz. */
  isAbandonedLongerThan(milliseconds: number): boolean {
    return this.clock() - this.lastJoinedAt > milliseconds;
  }

  viewFor(viewerId: string): SessionView {
    return {
      joinCode: this.joinCode,
      name: this.name,
      deck: this.deck,
      phase: this.phase,
      round: this.roundsPlayed,
      youId: viewerId,
      players: [...this.players.values()].map((player) => this.toPlayerView(player, viewerId)),
      canStart: this.startRoundViolation(viewerId) === null,
      canReveal: this.revealViolation(viewerId) === null,
      result: this.round?.result() ?? null,
      history: this.recentHistory(),
      referenceStory: this.referenceStory,
    };
  }

  private get phase(): RoundPhase {
    return this.round?.phase ?? 'lobby';
  }

  private archive(round: Round | null): void {
    const record = round?.record();
    if (record) this.history.push(record);
    this.history = this.recentHistory();
  }

  private recentHistory(): RoundRecord[] {
    const since = this.clock() - HISTORY_WINDOW_MS;
    return this.history.filter((record) => record.revealedAt >= since);
  }

  private playerByResumeToken(resumeToken: string | undefined): Player | undefined {
    if (!resumeToken) return undefined;
    return [...this.players.values()].find((player) => player.resumeToken === resumeToken);
  }

  private vacateSeat(playerId: string): void {
    this.players.delete(playerId);
    this.spectators.delete(playerId);
    this.round?.forget(playerId);
    if (playerId === this.adminId) {
      this.adminId = this.longestPresentOnlinePlayerId() ?? this.longestPresentPlayerId();
    }
    if (this.players.size === 0) this.closeRound();
  }

  /** Ist der Tisch leer, wandert die aufgedeckte Runde in den Verlauf – das Team kommt zur Lobby zurück. */
  private closeRound(): void {
    this.archive(this.round);
    this.round = null;
  }

  private removePlayersOfflineLongerThan(milliseconds: number): boolean {
    const absent = [...this.players.values()].filter((player) =>
      this.isOfflineLongerThan(player, milliseconds),
    );
    absent.forEach((player) => this.vacateSeat(player.id));
    return absent.length > 0;
  }

  private handOverAdminIfOfflineLongerThan(milliseconds: number): boolean {
    const admin = this.adminId === null ? undefined : this.players.get(this.adminId);
    if (!admin || !this.isOfflineLongerThan(admin, milliseconds)) return false;
    const successor = this.longestPresentOnlinePlayerId();
    if (successor === null) return false;
    this.adminId = successor;
    return true;
  }

  /** Spieler sind in Beitrittsreihenfolge gespeichert – der erste sitzt am längsten am Tisch. */
  private longestPresentPlayerId(): string | null {
    return this.players.keys().next().value ?? null;
  }

  private longestPresentOnlinePlayerId(): string | null {
    for (const player of this.players.values()) {
      if (player.offlineSince === null) return player.id;
    }
    return null;
  }

  /** Wer die Verbindung verloren hat, hält niemanden auf – seine Karte zählt, wenn sie schon liegt. */
  private onlinePlayerIds(): string[] {
    return [...this.players.values()]
      .filter((player) => player.offlineSince === null)
      .map((player) => player.id);
  }

  private isOfflineLongerThan(player: Player, milliseconds: number): boolean {
    return player.offlineSince !== null && this.clock() - player.offlineSince > milliseconds;
  }

  private activeRound(): Round {
    if (!this.round) throw new DomainError('round-not-active');
    return this.round;
  }

  private assertAdmin(playerId: string): void {
    if (playerId !== this.adminId) throw new DomainError('not-admin');
  }

  /** Für den Handelnden selbst: Ist er überhaupt am Tisch? */
  private requireMember(playerId: string): Player {
    const player = this.players.get(playerId);
    if (!player) throw new DomainError('not-a-member');
    return player;
  }

  /** Für den Betroffenen einer Admin-Aktion. */
  private assertPlayerExists(playerId: string): void {
    if (!this.players.has(playerId)) throw new DomainError('player-not-found');
  }

  /** Jeder am Tisch darf starten – der Ablauf hängt an niemandem allein. */
  private startRoundViolation(by: string): ErrorCode | null {
    if (!this.players.has(by)) return 'not-a-member';
    if (this.phase === 'voting') return 'round-already-active';
    if (this.players.size < MIN_PLAYERS_PER_ROUND) return 'not-enough-players';
    const estimators = this.players.size - this.spectators.size;
    if (estimators < MIN_ESTIMATORS_PER_ROUND) return 'not-enough-players';
    return null;
  }

  private revealViolation(by: string): ErrorCode | null {
    if (!this.players.has(by)) return 'not-a-member';
    if (!this.round?.isVoting) return 'round-not-active';
    if (!this.round.isCompleteFor(this.onlinePlayerIds())) return 'votes-missing';
    return null;
  }

  private toPlayerView(player: Player, viewerId: string): PlayerView {
    return {
      id: player.id,
      name: player.name,
      avatar: player.avatar,
      isAdmin: player.id === this.adminId,
      isOnline: player.offlineSince === null,
      isSpectator: this.spectators.has(player.id),
      status: this.round?.statusOf(player.id) ?? 'pending',
      uncertain: this.round?.isUncertain(player.id) ?? false,
      card: this.round?.cardVisibleTo(viewerId, player.id) ?? null,
      cardOpen: this.round?.isCardOpen(player.id) ?? false,
      replacedCard: this.round?.replacedCardOf(player.id) ?? null,
    };
  }
}

function parseSessionName(raw: string): string {
  const name = raw.trim();
  if (name.length === 0 || name.length > MAX_SESSION_NAME_LENGTH) {
    throw new DomainError('invalid-session-name');
  }
  return name;
}

function membershipOf(player: Player): Membership {
  return { playerId: player.id, resumeToken: player.resumeToken };
}
