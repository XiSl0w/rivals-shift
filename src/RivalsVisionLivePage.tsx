import { useId, useRef, useState } from 'react';
import {
  Activity, Ban, ChartNoAxesCombined, Check, ChevronRight, Clock3, Crosshair, ExternalLink, FileJson,
  HeartPulse, History, Layers3, Link2, LockKeyhole, MapPin, Radio, Shield, ShieldAlert, Swords, Trophy, Upload, UserRound, UsersRound, X,
  type LucideIcon,
} from 'lucide-react';
import { hasHiddenRivalsVisionNames, parseRivalsVisionLiveSnapshot, type RivalsVisionLiveSnapshot, type VisionHero, type VisionPlayer, type VisionTeam } from './rivalsvision-live';
import { suggestRivalsVisionBans, type VisionBan } from './rivalsvision-ban-advice';

const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 }).format;
const matchDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format;

function Artwork({ image, fallback: Icon, className }: { image?: string; fallback: LucideIcon; className?: string }) {
  return <span className={`vision-artwork ${className ?? ''}`} aria-hidden="true">
    <Icon size={15} />
    {image && <img key={image} src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.hidden = true; }} />}
  </span>;
}

function Hero({ hero }: { hero: VisionHero }) {
  return <span className="vision-live-hero">
    <Artwork image={hero.image} fallback={Crosshair} />
    <span className="vision-hero-copy"><b>{hero.name}</b>{hero.share != null && <small title="Share of recent games">{percent(hero.share)} played</small>}</span>
  </span>;
}

function BanList({ kind, items }: { kind: 'suggested' | 'caution'; items: VisionBan[] }) {
  const suggested = kind === 'suggested';
  const Icon = suggested ? Ban : ShieldAlert;
  return <section className={`vision-live-panel vision-draft-card ${kind}`}>
    <h4><span className="vision-icon-tile"><Icon size={17} /></span>{suggested ? 'Suggested bans' : 'Use caution banning'}</h4>
    {items.length ? <ul className="vision-ban-list">{items.map((item, index) => <li key={`${item.hero.name}-${index}`}>
      <div className="vision-ban-heading">
        <Hero hero={item.hero} />
      </div>
      {item.evidence.length > 0 && <ul>{item.evidence.map((evidence, index) => <li className="vision-ban-evidence" key={index}>
        <div className="vision-ban-player"><UserRound size={13} /><b>{evidence.side === 'friendly' ? 'Ally' : 'Opponent'}</b>{evidence.name && <span className="vision-live-player-name">{evidence.name}</span>}</div>
        <div className="vision-ban-stats">{[
          evidence.reportedShare != null ? `${percent(evidence.reportedShare)} hero share` : undefined,
          evidence.recentMatches ? `${evidence.heroMatches} of ${evidence.recentMatches} recent games` : undefined,
          evidence.heroMatches ? `${evidence.heroWins}W–${evidence.heroMatches - evidence.heroWins}L on hero` : undefined,
        ].flatMap((stat) => stat ? [<span key={stat}>{stat}</span>] : [])}</div>
      </li>)}</ul>}
    </li>)}</ul> : <p className="vision-ban-empty">{suggested ? 'No clear targets in the available opponent data.' : 'No strong ally preferences in the available data.'}</p>}
  </section>;
}

function Player({ player }: { player: VisionPlayer }) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyId = useId();
  const roles = player.roles?.toLowerCase() ?? '';
  const RoleIcon = roles.includes('/') ? Layers3 : /tank|vanguard/.test(roles) ? Shield : /support|strategist/.test(roles) ? HeartPulse : Crosshair;
  const { party } = player;
  const partyClass = party ? ` in-party party-tone-${(party.number - 1) % 4}` : '';

  return <li className={`vision-player${player.tracked ? ' tracked' : ''}${partyClass}`}>
    <div className="vision-live-player-head">
      <Artwork image={player.avatar} fallback={player.hiddenName ? LockKeyhole : UserRound} className="vision-live-avatar" />
      <div className="vision-player-identity">
        <b className="vision-live-player-name" title={player.hiddenName ? 'Name hidden by RivalsVision' : undefined}>{player.name}</b>
        {player.tracked && <span className="vision-tracked-label">Tracked player</span>}
        {party && <span className="vision-party-badge" title={`Party ${party.number}, ${party.size} players`}><Link2 size={12} />Party {party.number}</span>}
        {(player.roles || player.pool) && <span className="vision-player-role"><RoleIcon size={13} />{[player.roles, player.pool].filter(Boolean).join(' · ')}</span>}
      </div>
      {player.rank && <div className="vision-player-rank">
        <Artwork image={player.rankImage} fallback={Trophy} />
        <span><b>{player.rank}</b>{player.points != null && <small>{player.points}{player.pointsToNext != null ? ` / ${player.pointsToNext} pts` : ' pts'}</small>}</span>
      </div>}
    </div>
    {player.heroes.length > 0 && <div className="vision-live-heroes">
      {player.heroes.slice(0, 3).map((hero, index) => <Hero key={`${hero.name}-${index}`} hero={hero} />)}
    </div>}
    {(player.recent.length > 0 || (player.wins != null && player.losses != null)) && <div className="vision-player-form">
      {player.wins != null && player.losses != null && <span className="vision-player-record">
        <ChartNoAxesCombined size={14} />{player.wins}W–{player.losses}L{player.winRate != null && <b>{Math.round(player.winRate)}% WR</b>}
      </span>}
      {player.recent.length > 0 && <div className="vision-player-recent">
        <div className="vision-live-results" role="group" aria-label="Recent results">
          {player.recent.map(({ outcome, hero }, index) => <span className={outcome} title={[outcome === 'win' ? 'Win' : 'Loss', hero?.name].filter(Boolean).join(' · ')} aria-label={outcome} key={index}>
            {outcome === 'win' ? <Check size={11} /> : <X size={11} />}
          </span>)}
        </div>
        <button type="button" className="vision-history-toggle" aria-controls={historyId} aria-expanded={historyOpen} onClick={() => setHistoryOpen((open) => !open)}><History size={13} /> Match history</button>
      </div>}
    </div>}
    {player.recent.length > 0 && <div id={historyId} className="vision-match-history" hidden={!historyOpen}>
      {historyOpen && <ol aria-label="Recent match history">{player.recent.map(({ outcome, hero, playedAt }, index) => <li key={index}>
        <Artwork image={hero?.image} fallback={Crosshair} />
        <div><b>{hero?.name ?? 'Hero unavailable'}</b>{playedAt && <time dateTime={playedAt}>{matchDate(new Date(playedAt))}</time>}</div>
        <span className={outcome}>{outcome === 'win' ? <><Check size={12} />Win</> : <><X size={12} />Loss</>}</span>
      </li>)}</ol>}
    </div>}
  </li>;
}

function Team({ team }: { team: VisionTeam }) {
  const Icon = team.side === 'enemy' ? Swords : UsersRound;
  const partyCount = new Set(team.players.flatMap(({ party }) => party ? [party.number] : [])).size;
  const roster = [...team.players].sort((a, b) => (a.party?.number ?? Number.MAX_SAFE_INTEGER) - (b.party?.number ?? Number.MAX_SAFE_INTEGER));
  return <section className={`vision-live-panel vision-team ${team.side}`}>
    <header><h3><span className="vision-icon-tile"><Icon size={17} /></span>{team.label}</h3><div className="vision-team-count">
      <span>{team.players.length} {team.players.length === 1 ? 'player' : 'players'}</span>
      {partyCount > 0 && <span><Link2 size={13} />{partyCount} {partyCount === 1 ? 'party' : 'parties'}</span>}
    </div></header>
    <ul className="vision-live-roster">{roster.map((player) => <Player key={player.slot} player={player} />)}</ul>
  </section>;
}

function Snapshot({ snapshot, live }: { snapshot: RivalsVisionLiveSnapshot; live: boolean }) {
  const { game } = snapshot;
  const captured = snapshot.capturedAt && new Date(snapshot.capturedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  if (!game) return <section className="vision-live-panel vision-live-empty">
    <span className="vision-icon-tile"><Activity size={18} /></span>
    <div><h3>{snapshot.title || 'Lobby unavailable'}</h3><p>{snapshot.detail || 'Open the live preview for the current match status.'}</p></div>
    {captured && <time dateTime={snapshot.capturedAt}><Clock3 size={14} />{captured}</time>}
  </section>;

  const draft = suggestRivalsVisionBans(game.teams);
  return <>
    <section className="vision-live-panel vision-live-overview">
      {game.mapImage && <img className="vision-map-image" src={game.mapImage} alt="" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.hidden = true; }} />}
      <div className="vision-map-title">
        <span className="vision-icon-tile"><MapPin size={23} /></span>
        <div>
          <h3>{game.map || 'Live match'}</h3>
          <div className="vision-match-facts">
            {game.mode && <span><Trophy size={13} />{game.mode}</span>}
            {game.mapMode && <span>{game.mapMode}</span>}
            {snapshot.detail && <span>{snapshot.detail}</span>}
          </div>
        </div>
      </div>
      <div className="vision-capture"><Clock3 size={15} /><div><b>{live ? 'RivalsVision live feed' : 'Imported snapshot'}</b>{captured && <time dateTime={snapshot.capturedAt}>{captured}</time>}</div></div>
    </section>
    <section className="vision-live-draft" aria-labelledby="vision-draft-title">
      <div className="vision-section-heading"><h3 id="vision-draft-title"><Crosshair size={17} />Rival Shift draft advice</h3>
        {draft && <span><UsersRound size={14} />{draft.ownRead}/{draft.ownTotal} allies · {draft.enemyRead}/{draft.enemyTotal} opponents with hero data</span>}
      </div>
      {draft ? <div className="vision-live-grid"><BanList kind="suggested" items={draft.suggested} /><BanList kind="caution" items={draft.caution} /></div>
        : <div className="vision-live-panel vision-draft-card"><p className="vision-ban-empty">Both team assignments are needed for draft advice.</p></div>}
    </section>
    {game.teams.some((team) => team.players.some((player) => player.hiddenName)) && <p className="vision-roster-note"><LockKeyhole size={13} />Some player names are hidden by RivalsVision.</p>}
    <div className="vision-live-grid">
      {game.teams.map((team) => <Team team={team} key={team.camp} />)}
    </div>
  </>;
}

export function RivalsVisionLivePage({ previewUid, onPreviewUidChange, activeUid, privacyMode, snapshot, liveSnapshot, liveMessage, checking, searching, onStart, onStop, onImport, onOpenPreview, onAccounts }: {
  previewUid: string;
  onPreviewUidChange: (uid: string) => void;
  activeUid: string;
  privacyMode: boolean;
  snapshot: RivalsVisionLiveSnapshot | null;
  liveSnapshot: RivalsVisionLiveSnapshot | null;
  liveMessage?: string;
  checking: boolean;
  searching: boolean;
  onStart: () => void;
  onStop: () => void;
  onImport: (snapshot: RivalsVisionLiveSnapshot) => void;
  onOpenPreview: (uid: string) => Promise<void>;
  onAccounts: () => void;
}) {
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const watching = checking || searching;
  const inputUid = watching || liveSnapshot || liveMessage ? activeUid : previewUid;
  const uid = inputUid.trim();
  const validUid = /^\d+$/.test(uid);
  const dashboardSnapshot = liveSnapshot ?? (!watching && snapshot?.uid === uid ? snapshot : null);

  const openPreview = async () => {
    setError('');
    try { await onOpenPreview(uid); }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not open the RivalsVision preview.'); }
  };

  const importSnapshot = async (file: File) => {
    setError('');
    try {
      const next = parseRivalsVisionLiveSnapshot(JSON.parse(await file.text()));
      onImport(next);
      onPreviewUidChange(next.uid);
    } catch (error) {
      setError(error instanceof SyntaxError ? 'Choose a valid JSON snapshot file.' : error instanceof Error ? error.message : 'Could not import the snapshot.');
    }
  };

  return <main className="live-game-page">
    <header className="settings-header live-page-header vision-page-header">
      <div className="vision-page-title"><span className="vision-icon-tile"><Radio size={24} /></span><div><h2>Live game</h2><p>RivalsVision</p></div></div>
      <div className="live-page-actions">
        {watching ? <button className="manual-check-pill stop-search" onClick={onStop}><X size={13} /> Stop searching</button>
          : <button className="primary-button" disabled={!/^\d+$/.test(activeUid)} onClick={onStart}><Radio size={14} /> {liveSnapshot?.game ? 'Check next match' : 'Start live search'}</button>}
        <button className="secondary-button" onClick={onAccounts}><ChevronRight className="back-chevron" size={15} /> Accounts</button>
      </div>
    </header>
    <div className="live-game-scroll vision-live-scroll">
      <section className="vision-live-panel">
        <form className="vision-live-controls" onSubmit={(event) => { event.preventDefault(); if (validUid) void openPreview(); }}>
          <label>Marvel Rivals UID<span className="vision-uid-field"><UserRound size={15} /><input value={inputUid} readOnly={Boolean(watching || liveSnapshot || liveMessage)} type={privacyMode ? 'password' : 'text'} inputMode="numeric" autoComplete="off" onChange={(event) => { onPreviewUidChange(event.target.value); setError(''); }} placeholder="Enter a player UID" /></span></label>
          <button type="button" className="primary-button" onClick={() => fileInput.current?.click()}><Upload size={15} /> Import snapshot</button>
          <button type="submit" className="secondary-button" disabled={!validUid}><ExternalLink size={15} /> Open on RivalsVision</button>
          <input ref={fileInput} type="file" hidden accept=".json,application/json" onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void importSnapshot(file);
          }} />
        </form>
        {error && <p className="vision-live-error" role="alert">{error}</p>}
      </section>
      <section className="vision-lobby-dashboard" aria-label="Lobby dashboard">
        {(watching || liveMessage) && <div className="vision-live-panel vision-live-empty" role={liveMessage && !watching ? 'alert' : 'status'}>
          <span className="vision-icon-tile"><Radio size={18} /></span>
          <div><h3>{!watching ? 'RivalsVision live search' : !activeUid ? 'Link the active Steam account' : hasHiddenRivalsVisionNames(liveSnapshot) ? 'Waiting for hidden names' : 'Searching RivalsVision'}</h3>
            <p>{liveMessage || (!activeUid ? 'Add a linked Marvel Rivals UID to start searching.' : 'Rival Shift will keep checking the RivalsVision live feed.')}</p></div>
        </div>}
        {(dashboardSnapshot?.game || (dashboardSnapshot && !watching)) ? <Snapshot key={dashboardSnapshot.game?.id ?? dashboardSnapshot.capturedAt ?? dashboardSnapshot.uid} snapshot={dashboardSnapshot} live={dashboardSnapshot === liveSnapshot} />
          : watching || liveMessage ? null
          : <div className="vision-live-panel vision-live-empty">
            <span className="vision-icon-tile"><FileJson size={18} /></span>
            <div><h3>Lobby dashboard</h3><p>{activeUid ? 'Start live search for the active Steam account or import a snapshot.' : 'Link the active Steam account to start live search or import a snapshot.'}</p></div>
          </div>}
      </section>
    </div>
  </main>;
}
