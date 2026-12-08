# W16-A5 PROGRESS — Multiplayer join fixes (R9-18) + in-world sync advance

## Task list
- [ ] 0. Read W16-SHARED-BRIEF (done), Net.java showError taxonomy, our net-client.ts
- [ ] 1. Fix classifyNetError bogus alreadyconnected mapping (R9-18a)
- [ ] 2. Implement real already-connected state guard (idle/connecting/connected) per Java Net.connect
- [ ] 3. Verify proxy :3001 healthz alive
- [ ] 4. Live retest join flow end-to-end (agent-browser, screenshots)
- [ ] 5. Advance in-world sync: packet handlers scaffolding (WORLD_STREAM begin/end, ConnectConfirm, KICK, chat/players) — no-op offline
- [ ] 6. PROGRESS + final report W16-A5.md, lint own files

## Findings (append as discovered)
(see below; appended in chronological order)

## Findings log
- F1: proxy :3001 healthz = ok (restarted by orchestrator, verified alive).
- F2: Java Net.java showError taxonomy confirmed (L96-142): alreadyconnected via STRING arises from
  Net.connect() state-check IOException("alreadyconnected") (L173-180) and handleException's
  ClosedChannelException wrap (L89-90) — never from a server-side message. 'connection is closed'
  DOES appear in Java's L122 substring list, but only as an arc WRITE-on-closed-socket error, not a
  connect-phase error; our proxy relayed it for every handshake failure => false 已经连接。 (R9-18a).
- F3: arc Client.java (fetched Anuken/arc extensions/arcnet): client NEVER replies RegisterTCP; it
  WAITS for server RegisterTCP(id) then sends RegisterUDP(id) over UDP every 100ms until the server
  replies RegisterUDP over TCP (connect L156-182); notifyConnected (=> ConnectPacket send) fires
  only after UDP registration. arc Server.java L227-230: server CLOSES any TCP conn whose
  udpRemoteAddress is null => vanilla v7 servers REQUIRE the UDP registration; a TCP-only client
  can never join (why W15 stalled after the framework reply).
- F4: full v159.7 packet-ID table EXTRACTED FROM THE RELEASE JAR bytecode (Mindustry.jar v159.7
  GitHub release, Call.registerPackets invokedynamic→BootstrapMethods→ctor refs):
  ids 0-5 = StreamBegin/StreamChunk/WorldStream/ConnectPacket/AssetRequirementStream/AssetStream;
  6-164 = 159 *CallPacket classes (complete list in agent-ctx/w16a5-tmp/call-order.txt).
  Key ids: 28 ClientSnapshot, 33 ConnectConfirm, 60 Kick(KickReason), 61 Kick(String),
  80 PlayerDisconnect, 98 SendMessage(String), 99 SendMessage(String,String,Player),
  117 SetPosition, 133 StateSnapshot, 164 WorldDataBegin.
- F5: kick(KickReason) wire = 1 byte ordinal (TypeIO.writeKick L825-827); Player param = writeEntity
  4-byte id (-1 null, TypeIO L440-446); String = [b exists][writeUTF] (L1127-1135).
- F6: server join sequence (NetServer.java L158-325, L547-553): ConnectPacket -> validation ->
  sendWorldData => WorldStream = StreamBegin(id=2)+StreamChunks (NetConnection.sendStream L108-129,
  chunks NEVER lz4-compressed, PacketSerializer L566) carrying NetworkIO.writeWorld output wrapped
  in FastDeflaterOutputStream (zlib); client inflates (NetClient L149-154) then NetworkIO.loadWorld
  (NetworkIO.java L71-106). worldDataBegin is NOT sent on initial connect (only /sync + asset flow);
  the client's reset happens in the Connect handler. connectConfirm: client->server, packet id 33,
  empty payload (no non-player params).
- F7: arc keepAlive: send keepAlive (fe 02) if no write for 8s; server times out conn after 12s
  without reads (TcpConnection L16-18) — client must keep sending (snapshots/keepAlive).
- F8: world data read exists in our port: io/saveio.ts readDataPatches/readContentHeader/readMap/
  readTeamBlocks/readMarkers/readCustomChunks — NetworkIO.loadWorld can be built on them.
