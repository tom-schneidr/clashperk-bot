import { useEffect, useMemo, useState } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, Archive, Bell, CalendarDays, ChartNoAxesCombined, Check, CheckSquare,
  ChevronDown, ChevronRight, CircleCheck, Clock3, Crown, Flag, Gift, House,
  Link2, ListFilter, Menu, MessageSquareText, Plus, RefreshCw, Search, Settings, Shield,
  Swords, Ticket, Users, X,
} from 'lucide-react';
import { api, saveAdminToken } from './api';

const sections = [
  { title: 'Discord', items: [
    ['Server-Übersicht', '/overview', ChartNoAxesCombined], ['Clans verwalten', '/clans', Shield],
    ['Verknüpfungen', '/links', Link2], ['Aufstellungen', '/rosters', Users], ['Erinnerungen', '/reminders', Bell],
    ['Clan-Verlauf', '/logs', ScrollIcon], ['Server-Protokolle', '/server-logs', MessageSquareText],
    ['Schaltflächen', '/buttons', CheckSquare], ['Auto-Rollen', '/auto-roles', Crown], ['Sperrvermerke', '/flags', Flag],
    ['Verlosungen', '/giveaways', Gift], ['Tickets', '/tickets', Ticket], ['Servereinstellungen', '/server-settings', Settings],
  ]},
  { title: 'Entdecken', items: [['Aufgaben', '/tasks', CheckSquare], ['Kriege', '/wars', Swords], ['Hauptstadt-Raids', '/raids', Activity], ['Ereignisse', '/events', CalendarDays]] },
  { title: 'Statistiken', items: [['Ranglisten', '/stats/rankings', ChartNoAxesCombined], ['Legende Live', '/stats/legends', Activity], ['Saisonberichte', '/stats/reports/legend-league', Archive]] },
];

function ScrollIcon(props) { return <MessageSquareText {...props} />; }

const titles = Object.fromEntries(sections.flatMap((s) => s.items.map(([name, path]) => [path, name])));

function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [clans, setClans] = useState([]);
  const [feedEvents, setFeedEvents] = useState([]);
  const [activity, setActivity] = useState([]);
  const [lastCollectionAt, setLastCollectionAt] = useState(null);
  const [internalVisible, setInternalVisible] = useState(true);
  const [apiReady, setApiReady] = useState(false);
  const [apiError, setApiError] = useState('');
  const [addClanOpen, setAddClanOpen] = useState(false);
  const [editingClan, setEditingClan] = useState(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [privateNote, setPrivateNote] = useState(null);
  const current = location.pathname === '/' ? '/overview' : location.pathname;
  const title = titles[current] ?? (current.startsWith('/players/') ? 'Spielerprofil' : 'Saisonbericht');

  useEffect(() => {
    let alive = true;
    Promise.all([api('/bootstrap'), api('/feed'), api('/activity')]).then(([boot, feed, activityResult]) => {
      if (!alive) return;
      setClans(boot.clans.map((clan) => ({ ...clan, members: clan.member_count ?? 0, linked: clan.linked_count ?? 0 })));
      setLastCollectionAt(boot.last_collection_at);
      setInternalVisible(boot.settings.show_internal_switches !== false);
      setFeedEvents(feed.events);
      setActivity(activityResult.clans);
      setApiReady(true);
    }).catch((error) => { if (alive) setApiError(error.message); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    const refresh = () => api('/activity').then((result) => { if (alive) setActivity(result.clans); }).catch(() => {});
    const timer = window.setInterval(refresh, 300_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    let alive = true;
    const refresh = () => api('/feed').then((feed) => { if (alive) setFeedEvents(feed.events); }).catch(() => {});
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [location.pathname]);

  async function saveSwitches(value) {
    try {
      await api('/settings', { method: 'PUT', body: JSON.stringify({ show_internal_switches: value }) });
      setInternalVisible(value);
    } catch (error) { notify(error.message); }
  }
  async function showPrivateNote(tag) {
    try {
      const result = await api('/restricted');
      setPrivateNote(result.players.find((entry) => entry.player_tag === tag) ?? { player_tag: tag, comment: 'Kein aktiver Sperrvermerk gefunden.' });
    } catch (error) { notify(error.message); }
  }
  function notify(message) {
    setToast(message);
    window.setTimeout(() => setToast(''), 2600);
  }

  return <div className="app-shell">
    <aside className={`sidebar ${mobileNavOpen ? 'sidebar-open' : ''}`}>
      <div className="server-switcher">
        <span className="server-mark">K</span><span className="server-name"><strong>Kreuzritter · Vorschau</strong><small>{clans.length} {clans.length === 1 ? 'Clan' : 'Clans'} · Einzelserver</small></span>
      </div>
      <nav className="nav-scroll">
        <div className="nav-top">
          <NavLink to="/dashboard" className="nav-item" onClick={(e) => { e.preventDefault(); navigate('/overview'); }}><House/><span>Start</span></NavLink>
          <NavLink to="/search" className="nav-item"><Search/><span>Suche</span></NavLink>
        </div>
        {sections.map((section) => <div className="nav-section" key={section.title}>
          <div className="nav-heading">{section.title}</div>
          {section.items.map(([name, path, Icon]) => <NavLink key={path} to={path} className={({ isActive }) => `nav-item ${isActive || (path === '/overview' && current === '/') ? 'active' : ''}`} onClick={() => setMobileNavOpen(false)}>
            <Icon/><span>{name}</span>
          </NavLink>)}
        </div>)}
        <div className="nav-section"><div className="nav-heading">Mein Bereich</div>
          <NavLink to="/my-clans" className="nav-item"><Shield/><span>Meine Clans</span><span className="nav-count">{clans.length}</span></NavLink>
          <NavLink to="/accounts" className="nav-item"><Users/><span>Meine Accounts</span></NavLink>
        </div>
      </nav>
      <div className="user-card"><span className="avatar">K</span><span><strong>Lokale Vorschau</strong><small>Keine Discord-Anmeldung</small></span></div>
    </aside>

    {mobileNavOpen && <button className="scrim" aria-label="Menü schließen" onClick={() => setMobileNavOpen(false)} />}
    <main className="main-area">
      <header className="mobile-header"><button aria-label="Navigation öffnen" onClick={() => setMobileNavOpen(true)}><Menu/></button><b>Kreuzritter</b><button aria-label="Suche öffnen" onClick={() => navigate('/search')}><Search/></button></header>
      <div className="page-wrap">
        {apiError && <div className="privacy-hint"><Shield size={17}/><span><strong>Verbindung zum Kandidatendienst fehlgeschlagen.</strong> Starte den lokalen Dienst. {apiError}</span></div>}
        {apiReady && <div className="data-source-note">Getrennte Kandidateninstanz · lokale Datenbank</div>}
        <Routes>
          <Route path="/" element={<Overview clans={clans} activity={activity} lastCollectionAt={lastCollectionAt} onAdd={() => setAddClanOpen(true)} onSettings={() => navigate('/server-settings')} onManage={() => navigate('/clans')} />} />
          <Route path="/overview" element={<Overview clans={clans} activity={activity} lastCollectionAt={lastCollectionAt} onAdd={() => setAddClanOpen(true)} onSettings={() => navigate('/server-settings')} onManage={() => navigate('/clans')} />} />
          <Route path="/logs" element={<ClanLogs events={feedEvents} internalVisible={internalVisible} onToggle={saveSwitches} onSettings={() => navigate('/server-settings')} onPrivateNote={showPrivateNote} onProfile={(tag) => navigate(`/players/${encodeURIComponent(tag)}`)} />} />
          <Route path="/clans" element={<ClansPage clans={clans} lastCollectionAt={lastCollectionAt} onAdd={() => { setEditingClan(null); setAddClanOpen(true); }} onEdit={(clan) => { setEditingClan(clan); setAddClanOpen(true); }} onOpenLogs={() => navigate('/logs')} />} />
          <Route path="/links" element={<LinksPage clans={clans} />} />
          <Route path="/rosters" element={<CollectionPage clans={clans} moduleKey="rosters" title="Aufstellungen" description="Anmeldungen für Kriege und Clanereignisse vorbereiten." action="Aufstellung anlegen" icon={Users} empty="Noch keine Aufstellungen" />} />
          <Route path="/reminders" element={<CollectionPage clans={clans} moduleKey="reminders" title="Erinnerungen" description="Erinnerungen für Kriegsangriffe, Hauptstadt-Raids und Clanspiele vorbereiten." action="Erinnerung anlegen" icon={Bell} empty="Noch keine Erinnerungen" />} />
          <Route path="/server-logs" element={<CollectionPage clans={clans} moduleKey="server-logs" title="Server-Protokolle" description="Ereignisse auswählen, die im Discord-Server protokolliert werden sollen." action="Protokoll anlegen" icon={MessageSquareText} empty="Noch keine Protokolle eingerichtet" />} />
          <Route path="/buttons" element={<CollectionPage clans={clans} moduleKey="buttons" title="Schaltflächen" description="Discord-Nachrichten mit Schnellzugriffen vorbereiten." action="Schaltflächennachricht anlegen" icon={CheckSquare} empty="Noch keine Schaltflächennachrichten" />} />
          <Route path="/auto-roles" element={<CollectionPage clans={clans} moduleKey="auto-roles" title="Auto-Rollen" description="Regeln für Rollen anhand verknüpfter Spielkonten vorbereiten." action="Rollenregel anlegen" icon={Crown} empty="Noch keine Rollenregeln" />} />
          <Route path="/flags" element={<RestrictedPlayersPage onNotify={notify} />} />
          <Route path="/giveaways" element={<CollectionPage clans={clans} moduleKey="giveaways" title="Verlosungen" description="Verlosungen für den Server vorbereiten." action="Verlosung anlegen" icon={Gift} empty="Noch keine Verlosungen" />} />
          <Route path="/tickets" element={<CollectionPage clans={clans} moduleKey="tickets" title="Tickets" description="Private Supportbereiche für den Server vorbereiten." action="Ticketbereich anlegen" icon={Ticket} empty="Noch keine Ticketbereiche" />} />
          <Route path="/server-settings" element={<SettingsPage clans={clans} />} />
          <Route path="/tasks" element={<CollectionPage clans={clans} moduleKey="tasks" title="Aufgaben" description="Offene Aufgaben verknüpfter Spielkonten." action="Aufgabenansicht speichern" icon={CheckSquare} empty="Keine Aufgabenansicht eingerichtet" />} />
          <Route path="/wars" element={<WarsPage clans={activity} />} />
          <Route path="/raids" element={<CapitalRaidsPage clans={activity} />} />
          <Route path="/events" element={<CollectionPage clans={clans} moduleKey="events" title="Ereignisse" description="Spielereignisse für ausgewählte Clans vorbereiten." action="Ereignisregel anlegen" icon={CalendarDays} empty="Noch keine Ereignisregeln" />} />
          <Route path="/stats/rankings" element={<RankingsPage clans={clans} />} />
          <Route path="/stats/legends" element={<CollectionPage clans={clans} moduleKey="legend-live" title="Legende Live" description="Live-Übersicht der Legendenliga vorbereiten." action="Ansicht anlegen" icon={Activity} empty="Noch keine Live-Ansicht eingerichtet" />} />
          <Route path="/stats/reports/legend-league" element={<CollectionPage clans={clans} moduleKey="season-recaps" title="Saisonberichte" description="Leistungsübersichten vergangener Saisons vorbereiten." action="Bericht anlegen" icon={Archive} empty="Noch keine Saisonberichte" />} />
          <Route path="/my-clans" element={<ClansPage clans={clans} lastCollectionAt={lastCollectionAt} onAdd={() => { setEditingClan(null); setAddClanOpen(true); }} onEdit={(clan) => { setEditingClan(clan); setAddClanOpen(true); }} onOpenLogs={() => navigate('/logs')} />} />
          <Route path="/accounts" element={<PersonalAccountsPage />} />
          <Route path="/search" element={<SearchPage onProfile={(tag) => navigate(`/players/${encodeURIComponent(tag)}`)} />} />
          <Route path="/players/:tag" element={<PlayerPage />} />
          <Route path="*" element={<EmptyPage title={title} />} />
        </Routes>
      </div>
    </main>
    {addClanOpen && <AddClanModal initial={editingClan} onClose={() => { setAddClanOpen(false); setEditingClan(null); }} onSave={async (clan) => {
      try {
        const editing = Boolean(editingClan);
        const saved = await api('/clans', { method: editing ? 'PUT' : 'POST', body: JSON.stringify(clan) });
        setClans((currentClans) => editing
          ? currentClans.map((item) => item.tag === saved.tag ? { ...item, ...saved } : item)
          : [...currentClans, { ...saved, members: 0, linked: 0 }]);
        setAddClanOpen(false); setEditingClan(null); notify(editing ? `${saved.name} wurde aktualisiert` : `${saved.name} wurde hinzugefügt`);
      } catch (error) { notify(error.message); }
    }} />}
    {privateNote && <div className="modal-scrim" onClick={() => setPrivateNote(null)}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="restricted-title" onClick={(e) => e.stopPropagation()}><div className="modal-heading"><div><h2 id="restricted-title">Interner Sperrvermerk</h2><p>{privateNote.player_tag}</p></div><button className="icon-button" onClick={() => setPrivateNote(null)} aria-label="Schließen"><X size={19}/></button></div><p>{privateNote.comment}</p><div className="modal-actions"><button className="button button-primary" onClick={() => setPrivateNote(null)}>Schließen</button></div></div></div>}
    {toast && <div className="toast"><CircleCheck size={17}/>{toast}</div>}
  </div>;
}

function PageHeading({ title, subtitle, action, secondary, onAction, onSecondary }) {
  return <div className="page-heading">
    <div className="heading-copy"><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
    <div className="heading-actions">
      {secondary && <button className="button button-secondary" onClick={onSecondary}>{secondary.icon && <secondary.icon size={16}/>} {secondary.label}</button>}
      {action && <button className="button button-primary" onClick={onAction}>{action.icon && <action.icon size={16}/>} {action.label}</button>}
    </div>
  </div>;
}

function Surface({ title, icon: Icon, tone = 'neutral', trailing, children, className = '' }) {
  return <section className={`surface ${className}`}>
    <div className={`surface-head tone-${tone}`}>
      <div className="surface-title">{Icon && <span className="surface-icon"><Icon size={17}/></span>}<h2>{title}</h2></div>
      {trailing && <div className="surface-trailing">{trailing}</div>}
    </div>
    {children}
  </section>;
}

function Overview({ clans, activity, lastCollectionAt, onAdd, onSettings, onManage }) {
  return <>
    <PageHeading title="Kreuzritter" subtitle={`${clans.length} ${clans.length === 1 ? 'Clan' : 'Clans'} in der Familie`} secondary={{ label: 'Einstellungen', icon: Settings }} action={{ label: 'Clan hinzufügen', icon: Plus }} onSecondary={onSettings} onAction={onAdd}/>
    <div className="overview-stack">
      <Surface title="Systemstatus" icon={CircleCheck} tone="blue" className="health-surface"><div className="surface-body health-copy">{!clans.length ? 'Noch keine Clans eingetragen.' : lastCollectionAt ? `Kader zuletzt abgerufen: ${new Date(lastCollectionAt).toLocaleString('de-DE')}.` : 'Clans sind eingetragen. Der erste Kaderabruf steht noch aus.'}</div></Surface>
      <Surface title="Clans in der Familie" icon={Shield} tone="violet" trailing={`${clans.length} ${clans.length === 1 ? 'Clan' : 'Clans'}`} className="clans-surface">
        <div className="table-scroll"><table className="data-table"><thead><tr><th>Clan</th><th>Clan-Fortschritt</th><th>Krieg</th><th>Hauptstadt-Raid</th><th>Verknüpft</th></tr></thead><tbody>
          {clans.map((clan) => { const status = activity.find((item) => item.tag === clan.tag); return <tr key={clan.tag}><td><div className="clan-name-cell"><span className="war-dot"/><span><strong>{clan.name}</strong><small>{lastCollectionAt ? `${clan.members} Mitglieder` : 'Noch nicht synchronisiert'}</small></span></div></td><td><ClanProgressSummary item={status}/></td><td><ActivitySummary kind="war" item={status}/></td><td><ActivitySummary kind="raid" item={status}/></td><td className="link-percent">{clan.linked || '–'}</td></tr>; })}
        </tbody></table></div>
        {!clans.length && <div className="empty-state"><Shield size={24}/><strong>Familie einrichten</strong><span>Füge alle Familienclans hinzu, bevor du Snapshots aufnimmst.</span></div>}
        <button className="surface-link" onClick={onManage}>Clans verwalten <ChevronRight size={15}/></button>
      </Surface>
      <Surface title="Kommende Ereignisse" icon={CalendarDays} tone="blue" trailing="Lokale Zeit">
        <div className="empty-state"><CalendarDays size={24}/><strong>Spielkalender noch nicht importiert</strong><span>Aktuelle Kriegs- und Hauptstadt-Raid-Daten erscheinen oben. Saison- und Spielevents folgen mit dem Kalender-Modul.</span></div>
        <button className="surface-link" onClick={onSettings}>Einstellungen <ChevronRight size={15}/></button>
      </Surface>
      <Surface title="Einrichtung" icon={CircleCheck} trailing={`${clans.length ? 1 : 0} von 6 erledigt`}>
        <div className="setup-list">{[
          ['Clans hinzugefügt', `${clans.length} ${clans.length === 1 ? 'Clan' : 'Clans'} in ${new Set(clans.map((c) => c.category)).size} ${new Set(clans.map((c) => c.category)).size === 1 ? 'Kategorie' : 'Kategorien'}`, clans.length > 0, '/clans'],
          ['Clan-Verlauf', 'Automatische Überwachung noch nicht verbunden', false, '/logs'],
          ['Erinnerungen', 'Angriffs-Erinnerungen noch nicht verbunden', false, '/reminders'],
          ['Accounts verknüpfen', 'Discord-Anmeldung noch nicht eingerichtet', false, '/links'],
          ['Auto-Rollen', 'Rollenzuweisung noch nicht verbunden', false, '/auto-roles'],
          ['Sperrvermerke', 'Rückkehrhinweise im Feed vorbereiten', false, '/flags'],
        ].map(([label, detail, done, path]) => <NavLink to={path} className="setup-row" key={label}><span className={`setup-check ${done ? 'done' : ''}`}>{done && <Check size={13}/>}</span><strong>{label}</strong><small>{detail}</small><ChevronRight size={15}/></NavLink>)}</div>
      </Surface>
    </div>
  </>;
}

function warLabel(data) {
  return ({ inWar: 'Im Krieg', preparation: 'Vorbereitung', warEnded: 'Beendet', notInWar: 'Kein Krieg' })[data?.state] ?? data?.state ?? 'Unbekannt';
}

function formatGameTime(value) {
  if (!value) return 'offen';
  const compact = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(?:\.\d+)?Z$/.exec(value);
  const date = compact
    ? new Date(Date.UTC(Number(compact[1]), Number(compact[2]) - 1, Number(compact[3]), Number(compact[4]), Number(compact[5]), Number(compact[6])))
    : new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
}

function ActivitySummary({ kind, item }) {
  if (!item) return <span className="muted">Noch keine Daten</span>;
  const error = item[`${kind}_error`];
  const value = kind === 'war' ? item.war : item.raid?.items?.[0];
  if (error && !value) return <span className="muted" title={`Letzte Abfrage: ${error}`}>API nicht verfügbar</span>;
  if (!value) return <span className="muted">Noch keine Daten</span>;
  if (kind === 'war') return <><strong className={value.state === 'inWar' ? 'war-status' : ''}>{warLabel(value)}{error ? ' · veraltet' : ''}</strong>{value.opponent?.name && <small>gegen {value.opponent.name}</small>}</>;
  const state = value.state === 'ongoing' ? 'Läuft' : value.state === 'ended' ? 'Beendet' : value.state ?? 'Raid-Wochenende';
  return <><strong>{state}{error ? ' · veraltet' : ''}</strong>{Number.isFinite(value.capitalTotalLoot) && <small>{value.capitalTotalLoot.toLocaleString('de-DE')} Hauptstadtgold</small>}</>;
}

function ClanProgressSummary({ item }) {
  if (!item) return <span className="muted">Noch keine Daten</span>;
  const clan = item.clan;
  if (item.clan_error && !clan) return <span className="muted" title={`Letzte Abfrage: ${item.clan_error}`}>API nicht verfügbar</span>;
  if (!clan) return <span className="muted">Noch keine Daten</span>;
  const capitalLevel = clan.clanCapital?.capitalHallLevel;
  const capitalPoints = clan.clanCapitalPoints;
  return <><strong>Clan-Level {clan.clanLevel ?? '–'}{item.clan_error ? ' · veraltet' : ''}</strong><small>Hauptstadthalle {capitalLevel ?? '–'}{Number.isFinite(capitalPoints) ? ` · ${capitalPoints.toLocaleString('de-DE')} Punkte` : ''}</small></>;
}

function WarsPage({ clans }) {
  const [attackFilter, setAttackFilter] = useState('Alle');
  return <>
    <PageHeading title="Kriege" subtitle="Aktueller Kriegsstatus aller eingetragenen Familienclans." />
    {clans.length ? <div className="overview-stack">{clans.map((item) => {
      const war = item.war;
      const members = [...(war?.clan?.members ?? [])].sort((a, b) => (b.attacks?.length ?? 0) - (a.attacks?.length ?? 0));
      const opponentMembers = war?.opponent?.members ?? [];
      const opponentNames = new Map(opponentMembers.map((member) => [member.tag, member.name]));
      const attacks = [
        ...members.flatMap((member) => (member.attacks ?? []).map((attack) => ({ ...attack, attacker: member.name, side: 'family' }))),
        ...opponentMembers.flatMap((member) => (member.attacks ?? []).map((attack) => ({ ...attack, attacker: member.name, side: 'opponent' }))),
      ].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      const visibleAttacks = attacks.filter((attack) => attackFilter === 'Alle' || (attackFilter === 'Familie' ? attack.side === 'family' : attack.side === 'opponent'));
      const ownAttackCount = members.reduce((total, member) => total + (member.attacks?.length ?? 0), 0);
      const opponentAttackCount = opponentMembers.reduce((total, member) => total + (member.attacks?.length ?? 0), 0);
      return <Surface key={item.tag} title={item.name} icon={Swords} tone="blue" trailing={item.war_error ? `Veraltete Daten · ${item.war_error}` : war ? warLabel(war) : 'Noch nicht abgerufen'}>
        {item.war_error && war && <p className="activity-warning">Die letzte API-Abfrage ist fehlgeschlagen. Angezeigt wird der zuletzt erfolgreiche Stand.</p>}
        {war?.state === 'notInWar' ? <div className="empty-state"><Swords size={23}/><strong>Kein laufender Krieg</strong><span>Zuletzt geprüft: {item.war_checked_at ? new Date(item.war_checked_at).toLocaleString('de-DE') : 'unbekannt'}</span></div>
          : war ? <>
            <div className="war-score"><div><small>{war.clan?.name ?? item.name}</small><strong>{war.clan?.stars ?? 0}<span>{Number(war.clan?.destructionPercentage ?? 0).toLocaleString('de-DE')}%</span></strong></div><b>:</b><div><small>{war.opponent?.name ?? 'Gegner'}</small><strong>{war.opponent?.stars ?? 0}<span>{Number(war.opponent?.destructionPercentage ?? 0).toLocaleString('de-DE')}%</span></strong></div></div>
            <div className="raid-summary war-summary"><div><small>Größe</small><strong>{war.teamSize ?? '–'} gegen {war.teamSize ?? '–'}</strong></div><div><small>Angriffe · Familie</small><strong>{ownAttackCount} / {members.length * (war.attacksPerMember ?? 1)}</strong></div><div><small>Angriffe · Gegner</small><strong>{opponentAttackCount} / {opponentMembers.length * (war.attacksPerMember ?? 1)}</strong></div><div><small>{war.state === 'preparation' ? 'Start' : 'Ende'}</small><strong>{formatGameTime(war.state === 'preparation' ? war.startTime : war.endTime)}</strong></div></div>
            <Surface title="Angriffsverlauf" icon={Activity} tone="neutral" trailing={`${attacks.length} Angriffe`}>
              <div className="war-log-toolbar"><div className="segmented">{['Alle', 'Familie', 'Gegner'].map((name) => <button className={attackFilter === name ? 'selected' : ''} key={name} onClick={() => setAttackFilter(name)}>{name}</button>)}</div></div>
              {visibleAttacks.length ? <div className="war-attack-list">{visibleAttacks.map((attack, index) => <article className={`war-attack war-attack-${attack.side}`} key={`${attack.side}-${attack.order ?? index}-${attack.attacker}`}><span className="war-attack-order">{attack.order ?? index + 1}</span><div className="war-attack-detail"><strong>{attack.attacker}</strong><small>{attack.side === 'family' ? 'Unser Angriff' : 'Gegnerischer Angriff'} → {opponentNames.get(attack.defenderTag) ?? attack.defenderTag ?? 'Ziel'}</small></div><div className="war-attack-result"><strong>{'★'.repeat(Math.max(0, Math.min(3, attack.stars ?? 0)))}{'☆'.repeat(Math.max(0, 3 - (attack.stars ?? 0)))}</strong><small>{Number(attack.destructionPercentage ?? 0).toLocaleString('de-DE')}%</small></div></article>)}</div> : <div className="empty-state"><Activity size={22}/><strong>{war.state === 'preparation' ? 'Der Krieg startet bald' : 'Noch keine Angriffe'}</strong><span>Abgeschlossene Angriffe erscheinen hier mit Spieler, Ziel, Sternen und Zerstörung.</span></div>}
            </Surface>
            <Surface title="Aufstellung" icon={Users} tone="blue" trailing={`${members.length} Spieler`}>
              {members.length ? <div className="table-scroll"><table className="data-table member-table war-members"><thead><tr><th>Spieler</th><th>Angriffe</th><th>Gegnerische Angriffe</th></tr></thead><tbody>{members.map((member) => <tr key={member.tag}><td><div className="clan-name-cell"><span><strong>{member.name}</strong><small>{member.tag}</small></span></div></td><td>{member.attacks?.length ?? 0} / {war.attacksPerMember ?? 1}</td><td>{member.opponentAttacks ?? 0}</td></tr>)}</tbody></table></div> : <div className="empty-state"><Users size={22}/><strong>Keine Aufstellung verfügbar</strong></div>}
              <small className="activity-updated">Letzte erfolgreiche Abfrage: {item.war_success_at ? new Date(item.war_success_at).toLocaleString('de-DE') : 'keine'}</small>
            </Surface>
          </>
          : <div className="empty-state"><Swords size={23}/><strong>{item.war_error ? 'Kriegsdaten nicht verfügbar' : 'Noch keine Kriegsdaten'}</strong><span>{item.war_error ? 'Die API-Abfrage ist fehlgeschlagen. Frühere erfolgreiche Daten bleiben gespeichert.' : 'Der Aktivitäts-Collector hat den Clan noch nicht abgefragt.'}</span></div>}
    </Surface>; })}</div> : <Surface title="Kriege" icon={Swords} tone="blue"><div className="empty-state"><Swords size={23}/><strong>Keine Clans eingerichtet</strong><span>Füge zuerst Familienclans hinzu.</span></div></Surface>}
    <div className="privacy-hint"><Clock3 size={17}/><span>Kriegsdaten stammen aus der offiziellen Clash-of-Clans-API. Der Kandidaten-Collector fragt sie alle fünf Minuten ab; die API kann Änderungen verzögert bereitstellen.</span></div>
  </>;
}

function CapitalRaidsPage({ clans }) {
  return <>
    <PageHeading title="Hauptstadt-Raids" subtitle="Aktuelles und zuletzt veröffentlichtes Raid-Wochenende pro Familienclan." />
    {clans.length ? <div className="overview-stack">{clans.map((item) => {
      const season = item.raid?.items?.[0];
      const members = [...(season?.members ?? [])].sort((a, b) => (b.capitalResourcesLooted ?? 0) - (a.capitalResourcesLooted ?? 0));
      const trailing = item.raid_error ? `Veraltete Daten · ${item.raid_error}` : season?.state === 'ongoing' ? 'Läuft' : season?.state === 'ended' ? 'Beendet' : 'Noch nicht abgerufen';
      return <Surface key={item.tag} title={item.name} icon={Activity} tone="green" trailing={trailing}>
        {item.raid_error && season && <p className="activity-warning">Die letzte Raid-Abfrage ist fehlgeschlagen. Angezeigt wird der zuletzt erfolgreiche Stand.</p>}
        {season ? <>
          <div className="raid-summary">
            <div><small>Hauptstadtgold</small><strong>{Number(season.capitalTotalLoot ?? 0).toLocaleString('de-DE')}</strong></div>
            <div><small>Abgeschlossene Raids</small><strong>{season.raidsCompleted ?? '–'}</strong></div>
            <div><small>Angriffe</small><strong>{season.totalAttacks ?? '–'}</strong></div>
            <div><small>Mitglieder</small><strong>{members.length}</strong></div>
          </div>
          {members.length ? <div className="table-scroll"><table className="data-table member-table raid-members"><thead><tr><th>Spieler</th><th>Angriffe</th><th>Hauptstadtgold</th></tr></thead><tbody>{members.map((member) => <tr key={member.tag}><td><div className="clan-name-cell"><span><strong>{member.name}</strong><small>{member.tag}</small></span></div></td><td>{member.attacks ?? 0} / {(member.attackLimit ?? 0) + (member.bonusAttackLimit ?? 0)}</td><td>{Number(member.capitalResourcesLooted ?? 0).toLocaleString('de-DE')}</td></tr>)}</tbody></table></div> : <div className="empty-state"><Users size={22}/><strong>Keine Spielerwerte im API-Ergebnis</strong><span>Das Raid-Wochenende ist vorhanden, enthält aber keine Mitgliedsübersicht.</span></div>}
          <small className="activity-updated">{formatGameTime(season.startTime)} – {formatGameTime(season.endTime)} · letzte erfolgreiche Abfrage: {item.raid_success_at ? new Date(item.raid_success_at).toLocaleString('de-DE') : 'keine'}</small>
        </> : <div className="empty-state"><Activity size={22}/><strong>{item.raid_error ? 'Raid-Daten nicht verfügbar' : 'Noch keine Raid-Daten'}</strong><span>{item.raid_error ? 'Die API-Abfrage ist fehlgeschlagen. Frühere erfolgreiche Daten bleiben gespeichert.' : 'Der Aktivitäts-Collector hat den Clan noch nicht abgefragt.'}</span></div>}
      </Surface>;
    })}</div> : <Surface title="Hauptstadt-Raids" icon={Activity} tone="green"><div className="empty-state"><Activity size={22}/><strong>Keine Clans eingerichtet</strong><span>Füge zuerst Familienclans hinzu.</span></div></Surface>}
    <div className="privacy-hint"><Clock3 size={17}/><span>Angriffe und Hauptstadtgold stammen aus dem offiziellen Raid-Saison-Endpunkt. Die API veröffentlicht nur den aktuellen beziehungsweise letzten Datensatz und kann Werte verzögert aktualisieren.</span></div>
  </>;
}

function RankingsPage({ clans }) {
  const [metric, setMetric] = useState('trophies');
  const [clanTag, setClanTag] = useState('');
  const [result, setResult] = useState({ players: [], label: 'Trophäen' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ metric });
    if (clanTag) params.set('clan', clanTag);
    api(`/rankings?${params.toString()}`).then((data) => {
      if (active) setResult(data);
    }).catch((requestError) => {
      if (active) setError(requestError.message);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [metric, clanTag]);

  return <>
    <PageHeading title="Ranglisten" subtitle="Spielerwerte aus dem letzten Clankader und gespeicherten Profilen vergleichen." />
    <div className="ranking-toolbar">
      <label>Wert anzeigen<select value={metric} onChange={(event) => setMetric(event.target.value)}>
        <option value="trophies">Trophäen</option><option value="town_hall">Rathaus</option>
        <option value="donations">Spenden · Saison</option><option value="received">Erhalten · Saison</option>
        <option value="war_stars">Kriegssterne</option><option value="capital_contributions">Hauptstadtbeiträge</option>
      </select></label>
      <label>Clan<select value={clanTag} onChange={(event) => setClanTag(event.target.value)}>
        <option value="">Gesamte Familie</option>{clans.map((clan) => <option value={clan.tag} key={clan.tag}>{clan.name}</option>)}
      </select></label>
    </div>
    {error && <p className="form-error">{error}</p>}
    <Surface title={result.label || 'Rangliste'} icon={ChartNoAxesCombined} tone="violet" trailing={`${result.players?.length ?? 0} Spieler`}>
      {loading ? <div className="empty-state"><RefreshCw size={22} className="spin"/><strong>Rangliste wird geladen</strong></div> : result.players?.length ? <div className="table-scroll"><table className="data-table ranking-table"><thead><tr><th>Rang</th><th>Spieler</th><th>Clan</th><th>{result.label}</th></tr></thead><tbody>{result.players.map((player) => <tr key={player.player_tag}><td className="ranking-place">{player.rank}</td><td><div className="clan-name-cell"><span><strong>{player.player_name}</strong><small>{player.player_tag}</small></span></div></td><td><div className="clan-name-cell"><span><strong>{player.clan_name}</strong><small>{player.clan_tag}</small></span></div></td><td className="ranking-value">{Number(player.value).toLocaleString('de-DE')}</td></tr>)}</tbody></table></div> : <div className="empty-state"><ChartNoAxesCombined size={24}/><strong>{clans.length ? 'Noch keine Werte für diese Rangliste' : 'Zuerst Clans hinzufügen'}</strong><span>{metric === 'war_stars' || metric === 'capital_contributions' ? 'Diese Werte erscheinen, sobald ein Spielerprofil über die Suche oder den Clanverlauf geöffnet wurde.' : 'Werte erscheinen nach dem ersten erfolgreichen Kaderabruf.'}</span></div>}
    </Surface>
    <div className="privacy-hint"><Clock3 size={17}/><span>Die Liste enthält nur aktuelle Familienmitglieder. Kaderwerte stammen aus dem letzten vollständigen Abruf; Kriegssterne und Hauptstadtbeiträge werden aus bereits gespeicherten öffentlichen Spielerprofilen ergänzt.</span></div>
  </>;
}

function ClanLogs({ events, internalVisible, onToggle, onSettings, onPrivateNote, onProfile }) {
  const [filter, setFilter] = useState('Alle Ereignisse');
  const [query, setQuery] = useState('');
  const shown = useMemo(() => events.filter((event) => {
    if (event.kind === 'switch' && !internalVisible) return false;
    if (filter === 'Beitritte & Austritte' && !['join', 'return', 'leave'].includes(event.kind)) return false;
    if (filter === 'Interne Wechsel' && event.kind !== 'switch') return false;
    if (filter === 'Fortschritt & Rollen' && !['town_hall_upgrade', 'role_change', 'clan_level_upgrade', 'capital_hall_upgrade'].includes(event.kind)) return false;
    return `${event.player_name ?? event.name ?? ''} ${event.player_tag ?? event.tag ?? ''} ${event.from_clan ?? event.from ?? ''} ${event.to_clan ?? event.to ?? ''} ${event.clan_name ?? ''} ${event.payload?.before ?? ''} ${event.payload?.after ?? ''}`.toLowerCase().includes(query.toLowerCase());
  }), [events, filter, internalVisible, query]);
  return <>
    <PageHeading title="Clan-Verlauf" subtitle="Bewegungen, Clan-Fortschritte, Rathaus-Upgrades und Rollenänderungen in der gesamten Clanfamilie" action={{ label: 'Feed-Einstellungen', icon: Settings }} onAction={onSettings}/>
    <div className="toolbar">
      <div className="segmented">{['Alle Ereignisse', 'Beitritte & Austritte', 'Interne Wechsel', 'Fortschritt & Rollen'].map((name) => <button className={filter === name ? 'selected' : ''} key={name} onClick={() => setFilter(name)}>{name}</button>)}</div>
      <label className="search-field"><Search size={16}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Spieler oder Clan suchen"/></label>
    </div>
    <Surface title="Clanfamilie" icon={Activity} tone="blue" trailing={<label className="switch-label"><span>Interne Wechsel zeigen</span><button role="switch" aria-checked={internalVisible} className={`switch ${internalVisible ? 'on' : ''}`} onClick={() => onToggle(!internalVisible)}><span/></button></label>}>
    <div className="feed-list">{shown.length === 0 ? <div className="empty-state"><Activity size={24}/><strong>Keine Ereignisse vorhanden</strong><span>Beitritte, Austritte, Wechsel, Clan-Fortschritte, Rathaus-Upgrades und Rollenänderungen erscheinen hier nach dem jeweiligen Snapshot.</span></div> : shown.map((event) => <FeedCard event={event} key={event.feed_key ?? event.id} onPrivateNote={onPrivateNote} onProfile={onProfile}/>)}</div>
    </Surface>
    <div className="privacy-hint"><Shield size={17}/><span><strong>Sperrvermerke sind privat.</strong> Die Prüfung der Discord-Rollen wird vor einer externen Nutzung ergänzt.</span></div>
  </>;
}

function FeedCard({ event, onProfile, onPrivateNote }) {
  const clanProgress = event.kind === 'clan_level_upgrade' || event.kind === 'capital_hall_upgrade';
  const name = event.player_name ?? event.clan_name ?? event.name;
  const tag = event.player_tag ?? event.tag;
  const time = event.occurred_at ? new Date(event.occurred_at).toLocaleString('de-DE') : event.time;
  const clan = event.to_clan ?? event.from_clan ?? event.clan;
  const internal = event.kind === 'switch';
  const join = event.kind === 'join' || event.kind === 'return';
  const activity = event.kind === 'role_change' || event.kind === 'town_hall_upgrade';
  const activityText = event.kind === 'role_change'
    ? `Rolle: ${roleName(event.payload?.before)} → ${roleName(event.payload?.after)}`
    : event.kind === 'town_hall_upgrade'
      ? `Rathaus ${event.payload?.before ?? event.before_value ?? '?'} → ${event.payload?.after ?? event.after_value ?? '?'}`
      : event.kind === 'clan_level_upgrade'
        ? `Clan-Level ${event.payload?.before ?? event.before_value ?? '?'} → ${event.payload?.after ?? event.after_value ?? '?'}`
        : `Hauptstadthalle ${event.payload?.before ?? event.before_value ?? '?'} → ${event.payload?.after ?? event.after_value ?? '?'}`;
  const tone = event.restricted ? 'red' : internal ? 'gray' : join ? 'green' : event.kind === 'leave' ? 'red' : activity || clanProgress ? 'blue' : 'red';
  return <article className={`feed-row feed-${tone}`}>
    <div className="feed-main">
      <div className="player-heading">{clanProgress ? <strong>{event.clan_name ?? name}</strong> : <a href={`/players/${encodeURIComponent(tag)}`} onClick={(e) => { e.preventDefault(); onProfile(tag); }}>{name} ({tag})</a>}{!clanProgress && (event.previous || event.payload?.previous ? <span className="history-mark"><Clock3 size={13}/> Zuvor in der Familie</span> : null)}{event.restricted && <span className="restricted-mark"><Shield size={13}/> Rückkehr prüfen</span>}</div>
      {!internal && (event.payload?.town_hall || event.payload?.trophies || event.payload?.donations) && <div className="player-facts">{event.payload.town_hall && <span>Rathaus {event.payload.town_hall}</span>}{event.payload.trophies && <span>{event.payload.trophies} Trophäen</span>}{event.payload.donations && <span>{event.payload.donations} Spenden</span>}</div>}
      <div className="movement-line"><span className="clan-crest">✥</span>{clanProgress ? <span><strong>{event.kind === 'clan_level_upgrade' ? 'Clan-Level erhöht' : 'Hauptstadthalle verbessert'}</strong> · {activityText}</span> : activity ? <span><strong>{event.kind === 'role_change' ? 'Rollenänderung' : 'Rathaus-Upgrade'}</strong> · {activityText} · {event.clan_name ?? event.to_clan_name ?? clan}</span> : internal ? <span>{event.from_clan_name ?? event.from_clan ?? event.from} <span className="move-arrow">→</span> {event.to_clan_name ?? event.to_clan ?? event.to}</span> : join ? <span>Beitritt zu <strong>{event.to_clan_name ?? clan}</strong></span> : <span>Austritt aus <strong>{event.from_clan_name ?? clan}</strong></span>}<span className="movement-time">· {time}</span></div>
    </div>
    {!clanProgress && <div className="feed-actions"><button className="button button-secondary" onClick={() => onProfile(tag)}>Profil ansehen</button>{event.restricted && <button className="icon-button" aria-label="Privaten Sperrvermerk öffnen" title="Interner Sperrvermerk" onClick={() => onPrivateNote(tag)}><Shield size={17}/></button>}</div>}
  </article>;
}

function ClansPage({ clans, lastCollectionAt, onAdd, onEdit, onOpenLogs }) {
  const [search, setSearch] = useState('');
  const visible = clans.filter((clan) => `${clan.name} ${clan.tag}`.toLowerCase().includes(search.toLowerCase()));
  return <>
    <PageHeading title="Clans verwalten" subtitle="Füge alle Clans hinzu, die diese Instanz beobachten soll." action={{ label: 'Clan hinzufügen', icon: Plus }} onAction={onAdd}/>
    <div className="toolbar"><label className="search-field"><Search size={16}/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Clans suchen"/></label><button className="button button-secondary" onClick={onOpenLogs}><Activity size={16}/> Clan-Verlauf</button></div>
    <Surface title="Clanfamilie" icon={Shield} tone="violet" trailing={`${visible.length} ${visible.length === 1 ? 'Clan' : 'Clans'}`}>
      <div className="clan-list">{visible.map((clan) => <div className="clan-row" key={clan.tag}><span className="clan-badge">K</span><div className="clan-detail"><strong>{clan.name}</strong><small>{clan.tag} · {lastCollectionAt ? `${clan.members} Mitglieder` : 'Mitglieder noch nicht synchronisiert'}</small></div><span className="clan-category">{clan.category || 'Familie'}</span><button className="button button-secondary" onClick={() => onEdit(clan)}>Bearbeiten</button></div>)}
      {visible.length === 0 && <div className="empty-state"><Shield size={24}/><strong>Keine Clans eingetragen</strong><span>Füge den ersten Familienclan hinzu.</span></div>}</div>
    </Surface>
  </>;
}

function LinksPage({ clans }) {
  const [links, setLinks] = useState([]);
  const [adminToken, setAdminToken] = useState(localStorage.getItem('krh-admin-token') || '');
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  async function reload() {
    try {
      const result = await api('/links');
      setLinks(result.links); setLoaded(true); setError('');
    } catch (err) { setLoaded(false); setError(err.message); }
  }
  useEffect(() => { reload(); }, []);
  return <>
    <PageHeading title="Verknüpfungen" subtitle="Discord-Mitglieder mit Clash-of-Clans-Accounts verbinden."/>
    <Surface title="Account-Verknüpfungen" icon={Users} trailing={`${clans.length} konfigurierte Clans`}>
      {!loaded ? <div className="settings-content"><p>{error === 'Berechtigung erforderlich' ? 'Melde dich mit dem lokalen Admin-Schlüssel an, um die verknüpfte Accountliste einzusehen.' : 'Die Accountliste ist derzeit nicht erreichbar.'}</p><form className="form-grid" onSubmit={(event) => { event.preventDefault(); saveAdminToken(adminToken.trim()); reload(); }}><label>Admin-Schlüssel<input type="password" autoComplete="current-password" value={adminToken} onChange={(event) => setAdminToken(event.target.value)} /></label><button className="button button-primary">Zugang prüfen</button></form>{error && <p className="form-error">{error}</p>}</div> : links.length ? <div className="clan-list">{links.map((link) => <article className="clan-row" key={link.player_tag}><span className="clan-badge"><Link2 size={17}/></span><div className="clan-detail"><strong>{link.player_name || link.player_tag}</strong><small>{link.player_tag} · {link.clan_name || 'Derzeit in keinem Familienclan'} · Discord-ID {link.discord_user_id}</small></div></article>)}</div> : <div className="empty-state"><Users size={24}/><strong>Noch keine Account-Verknüpfungen</strong><span>Mitglieder verknüpfen ihren Tag privat mit dem Bot-Befehl /account_verknuepfen. Verknüpfungen lassen sich mit /account_trennen lösen.</span></div>}
    </Surface>
  </>;
}

function PersonalAccountsPage() {
  return <>
    <PageHeading title="Meine Accounts" subtitle="Deine Clash-of-Clans-Accounts, die mit Discord verknüpft sind."/>
    <Surface title="Persönliche Verknüpfungen" icon={Users}>
      <div className="empty-state"><Users size={24}/><strong>Discord-Anmeldung noch nicht eingerichtet</strong><span>Du kannst deine Tags im Kandidatenserver privat mit /account_verknuepfen verknüpfen. Die persönliche Kontenansicht folgt mit Discord-Anmeldung.</span></div>
    </Surface>
  </>;
}

function RestrictedPlayersPage({ onNotify }) {
  const [adminToken, setAdminToken] = useState(localStorage.getItem('krh-admin-token') || '');
  const [players, setPlayers] = useState([]);
  const [tag, setTag] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(false);

  async function loadPlayers() {
    saveAdminToken(adminToken.trim());
    try {
      const data = await api('/restricted');
      setPlayers(data.players);
      setConnected(true);
      setError('');
    } catch (err) {
      setConnected(false);
      setError(err.message);
    }
  }

  async function addPlayer(event) {
    event.preventDefault();
    try {
      await api('/restricted', { method: 'POST', body: JSON.stringify({ player_tag: tag, comment, actor: 'local-candidate-admin' }) });
      setTag(''); setComment('');
      await loadPlayers();
      onNotify('Sperrvermerk gespeichert');
    } catch (err) { setError(err.message); }
  }

  async function removePlayer(playerTag) {
    try {
      await api(`/restricted?tag=${encodeURIComponent(playerTag)}`, { method: 'DELETE' });
      setPlayers((items) => items.filter((item) => item.player_tag !== playerTag));
      onNotify('Sperrvermerk aufgehoben');
    } catch (err) { setError(err.message); }
  }

  return <>
    <PageHeading title="Familienweite Sperrvermerke" subtitle="Private Hinweise für die Clanführung; bei einer Rückkehr erscheint nur ein sichtbarer Prüfhinweis."/>
    <Surface title="Lokaler Admin-Zugang" icon={Shield} tone="blue">
      <form className="form-grid" onSubmit={(event) => { event.preventDefault(); loadPlayers(); }}>
        <label>Admin-Schlüssel<input type="password" autoComplete="current-password" value={adminToken} onChange={(event) => setAdminToken(event.target.value)} /></label>
        <button className="button button-primary" type="submit">Privaten Bereich öffnen</button>
      </form>
      {!connected && <p className="privacy-hint"><Shield size={16}/> Der Kommentar wird erst nach Freigabe durch diesen lokalen Schlüssel geladen. Discord-Rollenprüfung folgt noch.</p>}
      {error && <p className="form-error">{error}</p>}
    </Surface>
    {connected && <>
      <Surface title="Spieler markieren" icon={Flag} tone="red">
        <form className="form-grid" onSubmit={addPlayer}>
          <label>Spieler-Tag<input value={tag} onChange={(event) => setTag(event.target.value.toUpperCase())} placeholder="#SPIELERTAG" required /></label>
          <label>Interner Kommentar<textarea value={comment} onChange={(event) => setComment(event.target.value)} maxLength={2000} required /></label>
          <button className="button button-primary" type="submit">Sperrvermerk speichern</button>
        </form>
      </Surface>
      <Surface title="Aktive Sperrvermerke" icon={Flag} trailing={`${players.length} Spieler`}>
        {players.length ? <div className="clan-list">{players.map((player) => <article className="clan-row" key={player.player_tag}><span className="clan-badge"><Shield size={17}/></span><div className="clan-detail"><strong>{player.player_tag}</strong><small>{player.comment}</small></div><span className="clan-category">Privat</span><button className="button button-secondary" onClick={() => removePlayer(player.player_tag)}>Aufheben</button></article>)}</div> : <div className="empty-state"><Flag size={24}/><strong>Keine aktiven Sperrvermerke</strong><span>Ein Vermerk muss bewusst mit Begründung gesetzt werden.</span></div>}
      </Surface>
    </>}
  </>;
}

const MODULE_SCHEMAS = {
  reminders: { intro: 'Lege fest, welches Spielereignis eine Erinnerung auslösen soll.', fields: [
    { key: 'event_type', label: 'Erinnerung für', type: 'select', options: [['war', 'Clan-Krieg'], ['cwl', 'Clankriegsliga'], ['raid', 'Hauptstadt-Raid'], ['games', 'Clanspiele']] },
    { key: 'clan_tags', label: 'Clans', type: 'clans' }, { key: 'channel_id', label: 'Discord-Kanal-ID', type: 'text', required: true },
    { key: 'minutes_before', label: 'Minuten vor Ende', type: 'number', min: 0, max: 10080, value: 60 },
    { key: 'role_ids', label: 'Zu erwähnende Rollen-IDs', type: 'text', help: 'Kommagetrennte Discord-Rollen-IDs.' },
    { key: 'message', label: 'Nachricht', type: 'textarea' }, { key: 'linked_only', label: 'Nur verknüpfte Spieler berücksichtigen', type: 'checkbox' },
  ] },
  rosters: { intro: 'Konfiguriere eine Anmeldeliste und die Regeln für die Aufstellung.', fields: [
    { key: 'roster_type', label: 'Aufstellungstyp', type: 'select', options: [['war', 'Clan-Krieg'], ['cwl', 'Clankriegsliga']] },
    { key: 'clan_tags', label: 'Clans', type: 'clans' }, { key: 'channel_id', label: 'Anmeldekanal-ID', type: 'text', required: true },
    { key: 'minimum_town_hall', label: 'Mindest-Rathaus', type: 'number', min: 1, max: 18, value: 1 },
    { key: 'max_players', label: 'Plätze', type: 'number', min: 1, max: 50, value: 15 }, { key: 'ping_members', label: 'Mitglieder beim Start erwähnen', type: 'checkbox' },
  ] },
  'server-logs': { intro: 'Wähle Ereignisse und den Kanal für das Discord-Protokoll.', fields: [
    { key: 'channel_id', label: 'Protokollkanal-ID', type: 'text', required: true },
    { key: 'events', label: 'Ereignisse', type: 'multi', options: [['join', 'Beitritte'], ['leave', 'Austritte'], ['role', 'Rollenänderungen'], ['town_hall', 'Rathaus-Upgrades'], ['donations', 'Spendenstände']] },
  ] },
  buttons: { intro: 'Erstelle eine feste Nachricht mit den gewünschten Schnellzugriffen.', fields: [
    { key: 'channel_id', label: 'Kanal-ID', type: 'text', required: true }, { key: 'title', label: 'Titel', type: 'text' },
    { key: 'message', label: 'Nachricht', type: 'textarea' },
    { key: 'actions', label: 'Schaltflächen', type: 'multi', options: [['profile', 'Spielerprofil'], ['link', 'Account verknüpfen'], ['roster', 'Aufstellung'], ['clan', 'Clanübersicht']] },
  ] },
  'auto-roles': { intro: 'Lege eine Regel fest, die später Discord-Rollen anhand von Spielerdaten vergibt.', fields: [
    { key: 'clan_tags', label: 'Clans', type: 'clans' },
    { key: 'rule_type', label: 'Regel', type: 'select', options: [['clan', 'Mitglied in ausgewähltem Clan'], ['town_hall', 'Rathausstufe'], ['league', 'Heimatdorf-Liga']] },
    { key: 'value', label: 'Rathausstufe oder Liga', type: 'text' }, { key: 'role_id', label: 'Discord-Rollen-ID', type: 'text', required: true },
    { key: 'remove_on_exit', label: 'Rolle beim Verlassen des Clans entfernen', type: 'checkbox' },
  ] },
  giveaways: { intro: 'Speichere die Eckdaten einer Verlosung.', fields: [
    { key: 'channel_id', label: 'Kanal-ID', type: 'text', required: true }, { key: 'prize', label: 'Gewinn', type: 'text', required: true },
    { key: 'winner_count', label: 'Anzahl Gewinner', type: 'number', min: 1, max: 100, value: 1 },
    { key: 'ends_at', label: 'Endzeit', type: 'datetime' }, { key: 'required_role_id', label: 'Teilnahme-Rollen-ID (optional)', type: 'text' },
  ] },
  tickets: { intro: 'Richte das Ticket-Panel und die internen Supportkanäle ein.', fields: [
    { key: 'panel_channel_id', label: 'Panel-Kanal-ID', type: 'text', required: true }, { key: 'category_id', label: 'Kategorie-ID', type: 'text' },
    { key: 'transcript_channel_id', label: 'Protokollkanal-ID', type: 'text' }, { key: 'support_role_ids', label: 'Support-Rollen-IDs', type: 'text', help: 'Kommagetrennte Discord-Rollen-IDs.' },
    { key: 'message', label: 'Begrüßung im Ticket', type: 'textarea' },
  ] },
  tasks: { intro: 'Wähle eine gespeicherte Aufgabenansicht für verknüpfte Accounts.', fields: [
    { key: 'task_type', label: 'Aufgabenart', type: 'select', options: [['war', 'Offene Kriegsangriffe'], ['base', 'Fehlende Probe-Base'], ['games', 'Fehlende Clanspiele-Punkte'], ['link', 'Nicht verknüpfte Accounts']] },
    { key: 'clan_tags', label: 'Clans', type: 'clans' }, { key: 'channel_id', label: 'Ausgabekanal-ID (optional)', type: 'text' },
  ] },
  events: { intro: 'Wähle Spielereignisse, die später im Discord erscheinen sollen.', fields: [
    { key: 'clan_tags', label: 'Clans', type: 'clans' }, { key: 'channel_id', label: 'Kanal-ID', type: 'text', required: true },
    { key: 'events', label: 'Ereignisse', type: 'multi', options: [['join', 'Familienbeitritte'], ['leave', 'Familienaustritte'], ['switch', 'Interne Wechsel'], ['clan_level', 'Clan-Level-Up'], ['capital_hall', 'Hauptstadthallen-Level-Up'], ['role', 'Rollenänderungen'], ['town_hall', 'Rathaus-Upgrades']] },
  ] },
  'legend-live': { intro: 'Lege fest, welche Clans und welcher Zeitraum in der Legendenansicht erscheinen.', fields: [
    { key: 'clan_tags', label: 'Clans', type: 'clans' }, { key: 'channel_id', label: 'Kanal-ID (optional)', type: 'text' },
    { key: 'refresh_minutes', label: 'Aktualisierung in Minuten', type: 'number', min: 5, max: 1440, value: 30 },
  ] },
  'season-recaps': { intro: 'Wähle Kennzahlen für einen wiederkehrenden Saisonbericht.', fields: [
    { key: 'clan_tags', label: 'Clans', type: 'clans' }, { key: 'channel_id', label: 'Kanal-ID (optional)', type: 'text' },
    { key: 'metrics', label: 'Kennzahlen', type: 'multi', options: [['wars', 'Kriege'], ['donations', 'Spenden'], ['raids', 'Hauptstadt-Raids'], ['games', 'Clanspiele'], ['joins', 'Beitritte und Austritte']] },
    { key: 'schedule', label: 'Bericht', type: 'select', options: [['season', 'Nach jeder Saison'], ['monthly', 'Monatlich']] },
  ] },
};

function moduleDefaultConfig(moduleKey) {
  return Object.fromEntries((MODULE_SCHEMAS[moduleKey]?.fields ?? []).map((field) => [
    field.key,
    field.type === 'multi' || field.type === 'clans' ? [] : field.type === 'checkbox' ? false : field.value ?? '',
  ]));
}

function moduleSummary(moduleKey, config, clans) {
  const clanTags = Array.isArray(config.clan_tags) ? config.clan_tags : [];
  const clanNames = clanTags.map((tag) => clans.find((clan) => clan.tag === tag)?.name ?? tag);
  const channel = config.channel_id ?? config.panel_channel_id ?? config.channel ?? '';
  const options = MODULE_SCHEMAS[moduleKey]?.fields.find((field) => field.key === 'event_type' || field.key === 'roster_type' || field.key === 'task_type')?.options ?? [];
  const selection = options.find(([value]) => value === config.event_type || value === config.roster_type || value === config.task_type)?.[1];
  return [clanNames.join(', '), selection, channel ? `Kanal ${channel}` : ''].filter(Boolean).join(' · ');
}

function CollectionPage({ clans, moduleKey, title, description, action, icon: Icon, empty }) {
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [adminToken, setAdminToken] = useState(localStorage.getItem('krh-admin-token') || '');

  async function reload() {
    try { const result = await api(`/modules?key=${encodeURIComponent(moduleKey)}`); setItems(result.items); setError(''); }
    catch (err) { setError(err.message); }
  }
  useEffect(() => { reload(); }, [moduleKey]);

  async function saveItem(value) {
    setBusy(true);
    try {
      const method = value.id ? 'PUT' : 'POST';
      const saved = await api('/modules', { method, body: JSON.stringify({ ...value, module_key: moduleKey }) });
      setItems((current) => value.id ? current.map((item) => item.id === saved.id ? saved : item) : [saved, ...current]);
      setEditing(null); setError('');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function removeItem(id) {
    try {
      await api(`/modules?key=${encodeURIComponent(moduleKey)}&id=${id}`, { method: 'DELETE' });
      setItems((current) => current.filter((item) => item.id !== id));
    } catch (err) { setError(err.message); }
  }

  const visible = items.filter((item) => `${item.name} ${JSON.stringify(item.config ?? {})}`.toLowerCase().includes(search.toLowerCase()));
  return <>
    <PageHeading title={title} subtitle={description} action={{ label: action, icon: Plus }} onAction={() => setEditing({ name: '', config: moduleDefaultConfig(moduleKey), enabled: true })}/>
    <div className="toolbar"><label className="search-field"><Search size={16}/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`${title} durchsuchen`}/></label></div>
    {error === 'Berechtigung erforderlich' && <Surface title="Lokaler Admin-Zugang" icon={Shield} tone="blue"><form className="form-grid" onSubmit={(event) => { event.preventDefault(); saveAdminToken(adminToken.trim()); reload(); }}><label>Admin-Schlüssel<input type="password" autoComplete="current-password" value={adminToken} onChange={(event) => setAdminToken(event.target.value)} /></label><button className="button button-primary">Zugang prüfen</button></form><p className="form-error">{error}</p></Surface>}
    {error && error !== 'Berechtigung erforderlich' && <p className="form-error">{error}</p>}
    <Surface title={title} icon={Icon} tone="blue" trailing={`${items.length} ${items.length === 1 ? 'Eintrag' : 'Einträge'}`}>
      {visible.length ? <div className="clan-list">{visible.map((item) => <article className="clan-row" key={item.id}>
        <span className="clan-badge"><Icon size={17}/></span>
        <div className="clan-detail"><strong>{item.name}</strong><small>{moduleSummary(moduleKey, item.config ?? {}, clans) || 'Einstellungen gespeichert'} · {item.enabled ? 'Vorgemerkt · noch nicht live' : 'Pausiert'}</small></div>
        <button className="button button-secondary" onClick={() => setEditing(item)}>Bearbeiten</button>
        <button className="button button-secondary" onClick={() => removeItem(item.id)}>Löschen</button>
      </article>)}</div> : <div className="empty-state"><Icon size={24}/><strong>{empty}</strong><span>{search ? 'Keine passenden Einträge gefunden.' : 'Einträge werden hier dauerhaft in der lokalen Kandidaten-Datenbank gespeichert.'}</span></div>}
    </Surface>
    <div className="privacy-hint"><Clock3 size={17}/><span>Diese Einträge speichern derzeit nur Konfigurationen. Automatisches Posten, Rollenvergabe und Spielerdaten bleiben aus, bis die jeweiligen Discord- und API-Anschlüsse implementiert sind.</span></div>
    {editing && <ModuleItemModal moduleKey={moduleKey} clans={clans} title={title} action={action} initial={editing} busy={busy} onClose={() => setEditing(null)} onSave={saveItem}/>}
  </>;
}

function ModuleItemModal({ moduleKey, clans, title, action, initial, busy, onClose, onSave }) {
  const [name, setName] = useState(initial.name ?? '');
  const [config, setConfig] = useState(() => ({ ...moduleDefaultConfig(moduleKey), ...(initial.config ?? {}) }));
  const [enabled, setEnabled] = useState(initial.enabled ?? true);
  const fields = MODULE_SCHEMAS[moduleKey]?.fields ?? [];
  function update(key, value) { setConfig((current) => ({ ...current, [key]: value })); }
  function renderField(field) {
    const value = config[field.key] ?? (field.type === 'multi' || field.type === 'clans' ? [] : '');
    const options = field.type === 'clans' ? clans.map((clan) => [clan.tag, clan.name]) : field.options ?? [];
    if (field.type === 'multi' || field.type === 'clans') return <fieldset className="module-options" key={field.key}><legend>{field.label}</legend>{options.length ? <div className="module-option-grid">{options.map(([optionValue, label]) => <label key={optionValue}><input type="checkbox" checked={value.includes(optionValue)} onChange={(event) => update(field.key, event.target.checked ? [...value, optionValue] : value.filter((item) => item !== optionValue))}/><span>{label}</span></label>)}</div> : <small>{field.type === 'clans' ? 'Füge zuerst einen Clan zur Familie hinzu.' : 'Keine Optionen verfügbar.'}</small>}{field.help && <small>{field.help}</small>}</fieldset>;
    if (field.type === 'checkbox') return <label className="module-check" key={field.key}><input type="checkbox" checked={Boolean(value)} onChange={(event) => update(field.key, event.target.checked)}/><span>{field.label}</span></label>;
    if (field.type === 'select') return <label className="form-label" key={field.key}>{field.label}<select required={field.required} value={value} onChange={(event) => update(field.key, event.target.value)}><option value="">Bitte auswählen</option>{options.map(([optionValue, label]) => <option value={optionValue} key={optionValue}>{label}</option>)}</select>{field.help && <small>{field.help}</small>}</label>;
    if (field.type === 'textarea') return <label className="form-label" key={field.key}>{field.label}<textarea required={field.required} maxLength={2000} value={value} onChange={(event) => update(field.key, event.target.value)}/>{field.help && <small>{field.help}</small>}</label>;
    return <label className="form-label" key={field.key}>{field.label}<input type={field.type === 'number' ? 'number' : field.type === 'datetime' ? 'datetime-local' : 'text'} required={field.required} min={field.min} max={field.max} value={value} onChange={(event) => update(field.key, field.type === 'number' ? Number(event.target.value) : event.target.value)} />{field.help && <small>{field.help}</small>}</label>;
  }
  return <div className="modal-scrim" onClick={onClose}><div className="modal module-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
    <div className="modal-heading"><div><h2>{initial.id ? 'Eintrag bearbeiten' : action}</h2><p>{title} · lokale Konfiguration</p></div><button className="icon-button" aria-label="Schließen" onClick={onClose}><X size={19}/></button></div>
    <p className="module-intro">{MODULE_SCHEMAS[moduleKey]?.intro}</p>
    <form onSubmit={(event) => { event.preventDefault(); onSave({ id: initial.id, name: name.trim(), config, enabled }); }}>
      <label className="form-label">Name<input autoFocus required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
      {fields.map(renderField)}
      <label className="setting-row"><span><strong>Für spätere Ausführung vormerken</strong><small>Wird lokal gespeichert. Discord-Automation ist noch nicht verbunden.</small></span><button type="button" role="switch" aria-checked={enabled} className={`switch ${enabled ? 'on' : ''}`} onClick={() => setEnabled((value) => !value)}><span/></button></label>
      <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Abbrechen</button><button className="button button-primary" disabled={busy}>{busy ? 'Speichert …' : 'Konfiguration speichern'}</button></div>
    </form>
  </div></div>;
}

function SettingsPage({ clans }) {
  const [active, setActive] = useState('Abonnement');
  const items = ['Abonnement', 'Nachrichten', 'Link-Vorschauen', 'Discord-Ereignisse', 'Verwaltung'];
  return <>
    <PageHeading title="Servereinstellungen" subtitle="Einstellungen für die getrennte Kandidateninstanz." />
    <div className="settings-layout"><div className="settings-nav">{items.map((item) => <button className={active === item ? 'selected' : ''} onClick={() => setActive(item)} key={item}>{item}<ChevronRight size={15}/></button>)}</div>
      <Surface title={active} icon={Settings} tone="blue" className="settings-surface">
        <div className="settings-content"><p>Diese Einstellung ist noch nicht mit Discord verbunden. Änderungen werden nicht gespeichert oder ausgeführt.</p>{active === 'Verwaltung' ? <p>Rollenrechte werden später aus der Bot-Konfiguration geladen.</p> : active === 'Discord-Ereignisse' ? <p>Spielereignisse benötigen einen eigenen Scheduler und eine Discord-Kanalzuordnung.</p> : active === 'Nachrichten' ? <p>Clan-Verlauf: {clans.length} Clans konfiguriert. Kanalzuordnung folgt mit dem Discord-Bot.</p> : <p>{active === 'Abonnement' ? 'Die Kandidateninstanz verwendet ausschließlich lokale, kostenlose Komponenten.' : active === 'Link-Vorschauen' ? 'Link-Vorschauen erfordern einen laufenden Discord-Bot.' : 'Weitere Einstellungen werden nach dem Anschluss an Discord verfügbar.'}</p>}</div>
      </Surface>
    </div>
  </>;
}

function AddClanModal({ onClose, onSave, initial }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [tag, setTag] = useState(initial?.tag ?? '');
  const [category, setCategory] = useState(initial?.category ?? 'Familie');
  const [adminToken, setAdminToken] = useState(localStorage.getItem('krh-admin-token') || '');
  const [error, setError] = useState('');
  function submit(event) {
    event.preventDefault();
    const cleaned = tag.trim().toUpperCase().replace(/^#/, '');
    if (!/^[0289PYLQGRJCUV]+$/.test(cleaned) || cleaned.length < 5) { setError('Bitte gib einen gültigen Clan-Tag ein.'); return; }
    if (!name.trim()) { setError('Gib den Namen des Clans ein.'); return; }
    if (!adminToken.trim()) { setError('Gib den lokalen Admin-Schlüssel des Kandidatendienstes ein.'); return; }
    saveAdminToken(adminToken.trim());
    onSave({ name: name.trim(), tag: `#${cleaned}`, category: category.trim() || 'Familie' });
  }
  return <div className="modal-scrim" onClick={onClose}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="add-clan-title" onClick={(e) => e.stopPropagation()}>
    <div className="modal-heading"><div><h2 id="add-clan-title">{initial ? 'Clan bearbeiten' : 'Clan hinzufügen'}</h2><p>{initial ? 'Name und Kategorie der Clanfamilie ändern.' : 'Einen Clan zur beobachteten Clanfamilie hinzufügen.'}</p></div><button className="icon-button" onClick={onClose} aria-label="Schließen"><X size={19}/></button></div>
    <form onSubmit={submit}><label className="form-label">Clanname<input autoFocus value={name} onChange={(e) => { setName(e.target.value); setError(''); }} placeholder="Kreuzritter" /></label><label className="form-label">Clan-Tag<input value={tag} disabled={Boolean(initial)} onChange={(e) => { setTag(e.target.value); setError(''); }} placeholder="#CLAN_TAG" /></label><label className="form-label">Familienkategorie<input maxLength={40} value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Familie" /></label><label className="form-label">Lokaler Admin-Schlüssel<input type="password" autoComplete="current-password" value={adminToken} onChange={(e) => { setAdminToken(e.target.value); setError(''); }} /></label>{error && <p className="form-error">{error}</p>}<div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Abbrechen</button><button className="button button-primary" type="submit">{initial ? 'Änderungen speichern' : 'Clan hinzufügen'}</button></div></form>
  </div></div>;
}

function SearchPage({ onProfile }) {
  const [value, setValue] = useState('');
  const [players, setPlayers] = useState([]);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  async function search(event) {
    event.preventDefault();
    setSearched(true); setError('');
    try {
      const query = value.trim();
      const result = await api(`/players?q=${encodeURIComponent(query)}`);
      if (result.players.length || !query) { setPlayers(result.players); return; }
      const candidateTag = query.startsWith('#') ? query.toUpperCase() : `#${query.toUpperCase()}`;
      if (!/^#[0289PYLQGRJCUV]{5,}$/.test(candidateTag)) { setPlayers([]); return; }
      const live = await api(`/player-profile?tag=${encodeURIComponent(candidateTag)}`);
      const profile = live.profile;
      setPlayers([{ player_tag: profile.tag || candidateTag, player_name: profile.name, clan_name: profile.clan?.name || null, profile_source: 'offizielle Clash-of-Clans-API' }]);
    }
    catch (err) { setPlayers([]); setError(err.message); }
  }
  return <>
    <PageHeading title="Suche" subtitle="Familienmitglieder nach Name suchen oder ein beliebiges öffentliches Spielerprofil per Tag öffnen."/>
    <form className="global-search" onSubmit={search}><Search size={19}/><input value={value} onChange={(e) => setValue(e.target.value)} placeholder="Spielername oder Tag"/><button className="button button-primary">Suchen</button></form>
    {error && <p className="form-error">{error}</p>}
    <Surface title="Ergebnisse" icon={Search}>{players.length ? players.map((player) => <button className="result-row" key={player.player_tag} onClick={() => onProfile(player.player_tag)}><span className="avatar">{player.player_name.slice(0, 1)}</span><span><strong>{player.player_name} ({player.player_tag})</strong><small>{player.clan_name || 'Derzeit in keinem Familienclan'}{player.profile_source ? ` · ${player.profile_source}` : ''}</small></span><ChevronRight/></button>) : <div className="empty-state"><Search size={24}/><strong>{searched ? 'Keine Treffer' : 'Spieler suchen'}</strong><span>{searched ? 'Namenssuche nutzt gespeicherte Familiendaten. Für ein Spielerprofil außerhalb der Familie gib den vollständigen Tag ein.' : 'Mit einem Spieler-Tag kann auch ein öffentliches Profil außerhalb der Familie geladen werden.'}</span></div>}</Surface>
  </>;
}

function PlayerPage() {
  const { pathname } = useLocation();
  const tag = decodeURIComponent(pathname.split('/').pop() || '#PLAYER');
  const [tab, setTab] = useState('Übersicht');
  const [player, setPlayer] = useState(null);
  const [gameProfile, setGameProfile] = useState(null);
  const [profileMeta, setProfileMeta] = useState(null);
  const [profileError, setProfileError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  async function loadProfile(force = false, isActive = () => true) {
    if (force) setRefreshing(true); else setLoading(true);
    const encodedTag = encodeURIComponent(tag);
    const [familyResult, liveResult] = await Promise.all([
      api(`/players?tag=${encodedTag}`).then((data) => ({ data })).catch((error) => ({ error })),
      api(`/player-profile?tag=${encodedTag}${force ? '&refresh=1' : ''}`).then((data) => ({ data })).catch((error) => ({ error })),
    ]);
    if (!isActive()) return;
    setPlayer(familyResult.data || null);
    setGameProfile(liveResult.data?.profile || null);
    setProfileMeta(liveResult.data || null);
    setProfileError(liveResult.data?.refresh_error || liveResult.error?.message || '');
    setLoading(false);
    setRefreshing(false);
  }

  useEffect(() => {
    let active = true;
    setTab('Übersicht');
    loadProfile(false, () => active);
    return () => { active = false; };
  }, [tag]);

  const saved = player?.profile ?? {};
  const displayName = gameProfile?.name || player?.player_name || 'Spielerprofil';
  const clanName = gameProfile?.clan?.name || player?.clan_name || 'Derzeit in keinem Clan';
  const townHall = gameProfile?.townHallLevel ?? saved.town_hall;
  const stats = gameProfile ? [
    ['Erfahrungslevel', gameProfile.expLevel], ['Trophäen', gameProfile.trophies],
    ['Rekord-Trophäen', gameProfile.bestTrophies], ['Kriegssterne', gameProfile.warStars],
    ['Angriffssiege', gameProfile.attackWins], ['Verteidigungssiege', gameProfile.defenseWins],
    ['Spenden · Saison', gameProfile.donations], ['Erhalten · Saison', gameProfile.donationsReceived],
    ['Hauptstadtbeiträge', gameProfile.clanCapitalContributions], ['Bauarbeiterhalle', gameProfile.builderHallLevel],
    ['BH-Trophäen', gameProfile.builderBaseTrophies], ['BH-Rekord', gameProfile.bestBuilderBaseTrophies],
  ].filter(([, value]) => value !== null && value !== undefined) : [
    ['Trophäen', saved.trophies], ['Spenden', saved.donations], ['Erhalten', saved.received],
    ['Liga', saved.league], ['Rolle', saved.role],
  ].filter(([, value]) => value !== null && value !== undefined && value !== '');
  const unitGroups = gameProfile ? [
    ['Helden', gameProfile.heroes], ['Truppen', gameProfile.troops],
    ['Zauber', gameProfile.spells], ['Heldenausrüstung', gameProfile.heroEquipment],
  ].filter(([, items]) => Array.isArray(items) && items.length) : [];
  const achievements = gameProfile?.achievements ?? [];
  const hasFamilyHistory = Boolean(player?.events?.length);
  return <>
    <div className="player-top"><div className="player-mark">{townHall ? `TH ${townHall}` : '?'}</div><div><h1>{displayName}</h1><p>{tag} · {clanName}{gameProfile?.role ? ` · ${roleName(gameProfile.role)}` : ''}{gameProfile?.league?.name ? ` · ${gameProfile.league.name}` : ''}</p></div><button className="button button-secondary" onClick={() => loadProfile(true)} disabled={refreshing}><RefreshCw size={15} className={refreshing ? 'spin' : ''}/>{refreshing ? 'Aktualisiere …' : 'Aktualisieren'}</button><a className="button button-secondary" href={`https://link.clashofclans.com/en?action=OpenPlayerProfile&tag=${encodeURIComponent(tag.replace('#',''))}`} target="_blank" rel="noreferrer">Im Spiel öffnen <ChevronRight size={15}/></a></div>
    {gameProfile && profileMeta && <div className="profile-source">Offizielles Spielerprofil · Stand {new Date(profileMeta.fetched_at).toLocaleString('de-DE')}{profileMeta.stale ? ' · zwischengespeicherter Stand' : ''}</div>}
    {profileError && (gameProfile || player) && <div className="activity-warning">Live-Profil konnte nicht aktualisiert werden. {profileError}{gameProfile ? ' Der gespeicherte Stand bleibt sichtbar.' : ' Angezeigt werden nur gespeicherte Familienwerte.'}</div>}
    <div className="player-tabs">{['Übersicht', 'Einheiten', 'Erfolge', 'Familienverlauf'].map((name) => <button className={tab === name ? 'selected' : ''} onClick={() => setTab(name)} key={name}>{name}</button>)}</div>
    {loading ? <div className="empty-state"><RefreshCw size={22} className="spin"/><strong>Spielerprofil wird geladen</strong></div> : !gameProfile && !player ? <div className="empty-state"><Users size={24}/><strong>Spielerprofil nicht verfügbar</strong><span>{profileError || 'Dieser Spieler-Tag ist weder in der Familie gespeichert noch über die offizielle API abrufbar.'}</span></div> : tab === 'Übersicht' ? <>
      <Surface title="Spielerwerte" icon={Users} tone="blue" trailing={gameProfile ? 'Offizielle API' : 'Gespeicherter Familienstand'}><div className="profile-grid">{gameProfile && <div className="profile-stat"><small>Rathaus</small><strong>{gameProfile.townHallLevel ?? '–'}{gameProfile.townHallWeaponLevel ? ` · Waffe ${gameProfile.townHallWeaponLevel}` : ''}</strong></div>}{(gameProfile?.league?.name || saved.league) && <div className="profile-stat"><small>Heimatdorf-Liga</small><strong>{gameProfile?.league?.name || saved.league}</strong></div>}{(gameProfile?.role || saved.role) && <div className="profile-stat"><small>Clan-Rolle</small><strong>{roleName(gameProfile?.role || saved.role)}</strong></div>}{stats.map(([label, value]) => <div className="profile-stat" key={label}><small>{label}</small><strong>{Number.isFinite(value) ? Number(value).toLocaleString('de-DE') : value}</strong></div>)}</div>{!gameProfile && !stats.length && <div className="empty-state"><Users size={24}/><strong>Keine aktuellen Profilwerte</strong><span>Das Profil wird ergänzt, sobald die API-Abfrage eingerichtet ist oder neue Familiendaten vorliegen.</span></div>}</Surface>
      {(gameProfile?.legendStatistics || gameProfile?.builderBaseLeague?.name) && <Surface title="Liga und Legendenstatus" icon={Activity} tone="violet"><div className="profile-grid">{gameProfile.builderBaseLeague?.name && <div className="profile-stat"><small>Bauarbeiterbasis-Liga</small><strong>{gameProfile.builderBaseLeague.name}</strong></div>}{gameProfile.legendStatistics && <><div className="profile-stat"><small>Legendenrekord</small><strong>{Number(gameProfile.legendStatistics.bestSeason?.trophies ?? 0).toLocaleString('de-DE')} Trophäen</strong></div><div className="profile-stat"><small>Letzte Legenden-Saison</small><strong>{gameProfile.legendStatistics.bestSeason?.id || '–'}</strong></div></>}</div></Surface>}
    </> : tab === 'Einheiten' ? <div className="unit-sections">{unitGroups.length ? unitGroups.map(([title, items]) => <Surface title={title} icon={Swords} key={title}><div className="unit-grid">{items.map((item) => <article className="unit-card" key={`${title}-${item.name}-${item.village || ''}`}><strong>{item.name}</strong><small>{villageName(item.village)}</small><span>Stufe {item.level ?? '–'}{item.maxLevel ? ` / ${item.maxLevel}` : ''}</span></article>)}</div></Surface>) : <Surface title="Einheiten" icon={Swords}><div className="empty-state"><Swords size={24}/><strong>Keine Einheitendaten vorhanden</strong><span>Der offizielle API-Token ist erforderlich, um Helden, Truppen, Zauber und Ausrüstung abzurufen.</span></div></Surface>}</div> : tab === 'Erfolge' ? <Surface title="Erfolge" icon={CheckSquare} tone="violet" trailing={`${achievements.length} Erfolge`}>{achievements.length ? <div className="achievement-list">{achievements.map((achievement) => { const value = Number(achievement.value ?? 0); const target = Number(achievement.target ?? 0); const progress = target > 0 ? Math.min(100, Math.max(0, value / target * 100)) : 0; return <article className="achievement-row" key={achievement.name}><div className="achievement-copy"><strong>{achievement.name}</strong><span>{value.toLocaleString('de-DE')}{target ? ` / ${target.toLocaleString('de-DE')}` : ''}{achievement.stars !== undefined ? ` · ${achievement.stars} Sterne` : ''}</span></div>{target > 0 && <div className="achievement-track"><span style={{ width: `${progress}%` }}/></div>}</article>; })}</div> : <div className="empty-state"><CheckSquare size={24}/><strong>Erfolge nicht verfügbar</strong><span>Erfolgswerte erscheinen mit dem offiziellen Spielerprofil.</span></div>}</Surface> : <Surface title="Familienverlauf" icon={Activity} tone="blue">{hasFamilyHistory ? <div className="clan-list">{player.events.map((event) => <article className="clan-row" key={event.id}><span className="clan-badge">{event.kind === 'join' || event.kind === 'return' ? '↓' : event.kind === 'leave' ? '↑' : '↔'}</span><div className="clan-detail"><strong>{event.kind === 'join' ? 'Beitritt' : event.kind === 'return' ? 'Rückkehr' : event.kind === 'leave' ? 'Austritt' : 'Interner Wechsel'}</strong><small>{event.from_clan_name || ''}{event.from_clan_name && event.to_clan_name ? ' → ' : ''}{event.to_clan_name || ''} · {new Date(event.occurred_at).toLocaleString('de-DE')}</small></div></article>)}</div> : <div className="empty-state"><Activity size={24}/><strong>Kein Familienverlauf vorhanden</strong><span>Für diesen Tag wurden bisher keine Beitritts- oder Wechselereignisse gespeichert.</span></div>}</Surface>}
  </>;
}

function roleName(role) {
  return ({ member: 'Mitglied', elder: 'Ältester', coLeader: 'Co-Leader', leader: 'Anführer' })[role] || role;
}

function villageName(village) {
  return ({ home: 'Heimatdorf', builderBase: 'Bauarbeiterbasis' })[village] || 'Spielprofil';
}

function EmptyPage({ title }) { return <><PageHeading title={title}/><Surface title={title} icon={Clock3}><div className="empty-state"><Clock3 size={24}/><strong>Seite nicht gefunden</strong><span>Wähle einen Bereich aus der Navigation.</span></div></Surface></>; }

export default App;
