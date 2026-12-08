/**
 * Patch Multiplayer Rooms wrapper (window.patch.rooms) for 1v1, 2v2, and 3v3 team battles
 * using each player's upgraded pen and equipped single Signature Power.
 */
export class PatchRoomController {
  constructor() {
    this.room = null;
    this.myProfile = null;
    this.myTeam = 't1'; // 't1' (Blue) | 't2' (Red)
    this.preferredTeamSize = 1; // 1 | 2 | 3
    this.peerProfiles = {}; // playerId -> profile (+ team)
    this.lastSnapshotSeq = 0;

    this.onStateChange = null;
    this.onMatchStart = null;
    this.onRemoteShot = null;
    this.onSnapshot = null;
    this.onGameEvent = null;
    this.onDisconnected = null;

    this._handlers = {};
  }

  isSdkAvailable() {
    return Boolean(typeof window !== 'undefined' && window.patch?.rooms);
  }

  async getLaunchRoomCode() {
    try {
      if (!window.patch?.getLaunch) return null;
      const launch = await window.patch.getLaunch();
      return launch?.room ? String(launch.room).trim().toUpperCase() : null;
    } catch {
      return null;
    }
  }

  isInRoom() {
    return Boolean(this.room && this.room.status !== 'closed');
  }

  isHost() {
    return Boolean(this.room?.isHost);
  }

  getMyId() {
    return this.room?.me?.id ?? 'local';
  }

  getCode() {
    return this.room?.code ?? '';
  }

  _bindRoomEvents(room) {
    const syncState = () => {
      this._refreshPeerProfiles();
      if (this.room?.data?.teamSize) {
        this.preferredTeamSize = Number(this.room.data.teamSize) || 1;
      }
      this.onStateChange?.(this.getSummary());
    };

    const onPlayerJoin = (player) => {
      if (player?.data) {
        this.peerProfiles[player.id] = player.data;
      }
      if (this.myProfile) {
        try {
          room.send({ type: 'profile', profile: { ...this.myProfile, team: this.myTeam } });
        } catch {
          // Ignore transient send errors while connecting
        }
      }
      syncState();
    };

    const onPlayerLeave = (player) => {
      if (player?.id) {
        delete this.peerProfiles[player.id];
      }
      syncState();
    };

    const onPlayerData = (player) => {
      if (player?.id && player?.data) {
        this.peerProfiles[player.id] = player.data;
      }
      syncState();
    };

    const onMessage = (msg, from) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'profile' && msg.profile) {
        if (from?.id) {
          this.peerProfiles[from.id] = msg.profile;
        }
        syncState();
        return;
      }
      if (msg.type === 'room_meta' && msg.teamSize) {
        this.preferredTeamSize = Number(msg.teamSize) || 1;
        this.onStateChange?.(this.getSummary());
        return;
      }
      if (msg.type === 'match_start') {
        this.onMatchStart?.(msg, from);
        return;
      }
      if (msg.type === 'shot') {
        this.onRemoteShot?.(msg, from);
        return;
      }
      if (msg.type === 'snapshot') {
        if (typeof msg.seq === 'number' && msg.seq <= this.lastSnapshotSeq) return;
        if (typeof msg.seq === 'number') this.lastSnapshotSeq = msg.seq;
        this.onSnapshot?.(msg);
        return;
      }
      if (msg.type === 'event') {
        this.onGameEvent?.(msg.event, msg.payload);
      }
    };

    const onClosed = (reason) => {
      const msg = reason || 'Room connection closed.';
      this._unbindRoomEvents();
      this.room = null;
      this.onStateChange?.(this.getSummary());
      this.onDisconnected?.(msg);
    };

    this._handlers = {
      playerjoin: onPlayerJoin,
      playerleave: onPlayerLeave,
      playerdata: onPlayerData,
      data: syncState,
      hostchange: syncState,
      reconnecting: syncState,
      reconnected: syncState,
      message: onMessage,
      closed: onClosed,
    };

    for (const [evt, fn] of Object.entries(this._handlers)) {
      room.on?.(evt, fn);
    }
  }

  _unbindRoomEvents() {
    if (!this.room?.off) return;
    for (const [evt, fn] of Object.entries(this._handlers)) {
      this.room.off(evt, fn);
    }
    this._handlers = {};
  }

  _refreshPeerProfiles() {
    if (!this.room) return;
    for (const player of this.room.players ?? []) {
      if (player.data) {
        this.peerProfiles[player.id] = player.data;
      }
    }
  }

  _pickInitialTeamForJoin(room) {
    if (room.isHost) return 't1';
    let t1Count = 0;
    let t2Count = 0;
    for (const p of room.players ?? []) {
      if (p.id === room.me?.id) continue;
      const team = this.peerProfiles[p.id]?.team ?? p.data?.team ?? 't1';
      if (team === 't2') t2Count += 1;
      else t1Count += 1;
    }
    return t1Count <= t2Count ? 't1' : 't2';
  }

  async createRoom(myProfile, teamSize = 1) {
    if (!this.isSdkAvailable()) {
      throw new Error('Online rooms require Patch (patch.gg or pch dev).');
    }
    await this.leaveRoom();
    const safeSize = [1, 2, 3].includes(Number(teamSize)) ? Number(teamSize) : 1;
    this.preferredTeamSize = safeSize;
    this.myTeam = 't1';
    this.myProfile = { ...myProfile, team: this.myTeam };
    this.peerProfiles = {};
    this.lastSnapshotSeq = 0;

    const room = await window.patch.rooms.create({
      max: safeSize * 2,
      listed: false,
      data: { hostId: null, teamSize: safeSize },
      keep: 30000,
    });
    this.room = room;
    this._bindRoomEvents(room);
    await room.setMyData?.(this.myProfile);
    if (room.isHost && room.setData) {
      await room.setData({ hostId: room.me?.id ?? null, teamSize: safeSize });
    }
    this._refreshPeerProfiles();
    const summary = this.getSummary();
    this.onStateChange?.(summary);
    return summary;
  }

  async joinRoom(code, myProfile) {
    if (!this.isSdkAvailable()) {
      throw new Error('Online rooms require Patch (patch.gg or pch dev).');
    }
    const cleanCode = String(code ?? '').trim().toUpperCase();
    if (!cleanCode) {
      throw new Error('Enter a valid room code from your friend.');
    }

    await this.leaveRoom();
    this.peerProfiles = {};
    this.lastSnapshotSeq = 0;

    const room = await window.patch.rooms.join(cleanCode);
    this.room = room;
    this._bindRoomEvents(room);
    this._refreshPeerProfiles();
    this.myTeam = this._pickInitialTeamForJoin(room);
    if (room.data?.teamSize) {
      this.preferredTeamSize = Number(room.data.teamSize) || 1;
    }
    this.myProfile = { ...myProfile, team: this.myTeam };
    await room.setMyData?.(this.myProfile);
    room.send?.({ type: 'profile', profile: this.myProfile });
    const summary = this.getSummary();
    this.onStateChange?.(summary);
    return summary;
  }

  async quickMatch(myProfile, teamSize = 1) {
    if (!this.isSdkAvailable()) {
      throw new Error('Online rooms require Patch (patch.gg or pch dev).');
    }
    await this.leaveRoom();
    const safeSize = [1, 2, 3].includes(Number(teamSize)) ? Number(teamSize) : 1;
    this.preferredTeamSize = safeSize;
    this.peerProfiles = {};
    this.lastSnapshotSeq = 0;

    const room = await window.patch.rooms.quickMatch({
      max: safeSize * 2,
      data: { teamSize: safeSize },
      keep: 30000,
    });
    this.room = room;
    this._bindRoomEvents(room);
    this._refreshPeerProfiles();
    this.myTeam = this._pickInitialTeamForJoin(room);
    this.myProfile = { ...myProfile, team: this.myTeam };
    await room.setMyData?.(this.myProfile);
    room.send?.({ type: 'profile', profile: this.myProfile });
    const summary = this.getSummary();
    this.onStateChange?.(summary);
    return summary;
  }

  async switchMyTeam() {
    if (!this.room) return;
    this.myTeam = this.myTeam === 't1' ? 't2' : 't1';
    if (this.myProfile) {
      await this.updateMyProfile(this.myProfile);
    }
    this.onStateChange?.(this.getSummary());
  }

  async setRoomTeamSize(teamSize) {
    const safeSize = [1, 2, 3].includes(Number(teamSize)) ? Number(teamSize) : 1;
    this.preferredTeamSize = safeSize;
    if (this.room?.isHost) {
      try {
        await this.room.setData?.({ ...(this.room.data ?? {}), teamSize: safeSize });
        this.room.send?.({ type: 'room_meta', teamSize: safeSize });
      } catch {
        // Ignore transient sync issues
      }
    }
    this.onStateChange?.(this.getSummary());
  }

  async updateMyProfile(myProfile) {
    this.myProfile = { ...myProfile, team: this.myTeam };
    if (!this.room) return;
    try {
      await this.room.setMyData?.(this.myProfile);
      this.room.send?.({ type: 'profile', profile: this.myProfile });
    } catch {
      // Ignore profile broadcast failure while leaving
    }
  }

  async copyInviteLink() {
    if (!this.room?.invite) return null;
    return this.room.invite();
  }

  getSummary() {
    if (!this.room) {
      return {
        connected: false,
        sdkAvailable: this.isSdkAvailable(),
        code: '',
        isHost: false,
        status: 'offline',
        teamSize: this.preferredTeamSize,
        myId: null,
        myTeam: this.myTeam,
        players: [],
        t1Members: [],
        t2Members: [],
        hostProfile: null,
        guestProfile: null,
        readyToStart: false,
      };
    }

    const players = this.room.players ?? [];
    const myId = this.room.me?.id ?? null;
    const hostPlayer = this.room.host ?? players[0] ?? null;
    const teamSize = Number(this.room.data?.teamSize) || this.preferredTeamSize || 1;

    const members = players.map((p, idx) => {
      const prof =
        (p.id === myId ? this.myProfile : null) ?? this.peerProfiles[p.id] ?? p.data ?? null;
      const defaultTeam = idx % 2 === 0 ? 't1' : 't2';
      const team = prof?.team === 't1' || prof?.team === 't2' ? prof.team : defaultTeam;
      return {
        id: p.id,
        isMe: p.id === myId,
        isHost: hostPlayer ? p.id === hostPlayer.id : idx === 0,
        team,
        name: prof?.name ?? p.name ?? `Player ${idx + 1}`,
        level: prof?.level ?? 1,
        upgrades: prof?.upgrades ?? {},
        signaturePower: prof?.signaturePower ?? 'clone',
        equippedPenId: prof?.equippedPenId ?? 'classic_bic',
      };
    });

    const t1Members = members.filter((m) => m.team === 't1');
    const t2Members = members.filter((m) => m.team === 't2');

    // Ready once host + at least 1 other friend have joined & shared profiles
    const allHaveProfiles = players.every(
      (p) => p.id === myId || Boolean(this.peerProfiles[p.id] ?? p.data),
    );
    const readyToStart = Boolean(this.room.isHost && players.length >= 2 && allHaveProfiles);

    return {
      connected: this.room.status !== 'closed',
      sdkAvailable: this.isSdkAvailable(),
      code: this.room.code,
      isHost: Boolean(this.room.isHost),
      status: this.room.status ?? 'open',
      teamSize,
      myId,
      myTeam: this.myTeam,
      players,
      t1Members,
      t2Members,
      hostProfile: members.find((m) => m.isHost) ?? null,
      guestProfile: members.find((m) => !m.isHost) ?? null,
      readyToStart,
    };
  }

  sendMatchStart(payload) {
    if (!this.room?.isHost) return;
    this.lastSnapshotSeq = 0;
    this.room.send?.({
      type: 'match_start',
      ...payload,
    });
  }

  sendShot(payload) {
    if (!this.room) return;
    this.room.send?.({
      type: 'shot',
      ...payload,
    });
  }

  sendSnapshot(snapshot) {
    if (!this.room?.isHost) return;
    this.room.send?.(snapshot);
  }

  sendGameEvent(event, payload = {}) {
    if (!this.room) return;
    this.room.send?.({
      type: 'event',
      event,
      payload,
    });
  }

  async leaveRoom() {
    if (!this.room) return;
    const oldRoom = this.room;
    this._unbindRoomEvents();
    this.room = null;
    this.peerProfiles = {};
    try {
      await oldRoom.leave?.();
    } catch {
      // Ignore already-closed room errors
    }
    this.onStateChange?.(this.getSummary());
  }
}
