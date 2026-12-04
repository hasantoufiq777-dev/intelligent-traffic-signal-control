// The dashboard combines recorded comparisons with the live network and its inspection tools.
// Map, driver perspective and detail tabs consume the same unmodified simulation stream.
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import DrivePanel from '../components/DrivePanel.jsx';
import EcoOverview from '../components/EcoOverview.jsx';
import EventLog from '../components/EventLog.jsx';
import Icon from '../components/Icon.jsx';
import JunctionPanel from '../components/JunctionPanel.jsx';
import MyCarPanel from '../components/MyCarPanel.jsx';
import { AmbulanceList, IncidentList, StatusStrip } from '../components/NetworkStatus.jsx';
import NowPlaying from '../components/NowPlaying.jsx';
import TrafficMap from '../components/TrafficMap.jsx';
import RouteExplorer from '../components/RouteExplorer.jsx';
import ZonePanel from '../components/ZonePanel.jsx';
import { useLive } from '../hooks/useLiveSocket.js';
import { usePersistentState } from '../hooks/usePersistentState.js';
import { FLAG } from '../lib/vehicles.js';
import { fmt, isNum } from '../lib/format.js';
import { phaseName } from '../lib/labels.js';
import { useAuth } from '../hooks/useAuth.js';
import TrafficMetrics from '../components/TrafficMetrics.jsx';
const DashboardAnalytics = lazy(() => import('../components/DashboardAnalytics.jsx'));

const DASHBOARD_EVENTS = new Set(['preempt_start', 'preempt_end', 'incident_start', 'incident_detected', 'incident_end', 'ev_reroute',
  'reroute', 'driver_start', 'driver_end', 'zone_activated', 'zone_guided', 'zone_ev_priority', 'zone_deactivated']);
const JUNCTION_ORDER = ['J2', 'J3', 'J0', 'J1']; // as on the map: J2 J3 north, J0 J1 south
const DETAIL_TABS = [['overview', 'Overview'], ['junction', 'Junction'], ['vehicle', 'Vehicle'], ['routes', 'Routes']];
// three.js is loaded only when the driver perspective is opened
const DriverView3D = lazy(() => import('../components/DriverView3D.jsx'));
const VIEW_STORAGE_KEY = 'itsc-view';

const STALE = {
  STOPPED: 'Simulation stopped: the map shows the last state of the previous run',
  STOPPING: 'The simulation is stopping',
  STARTING: 'The simulation is starting',
  FAILED: 'The simulation failed: the map shows the last state received',
  RECOVERING: 'The simulation failed and is being restarted',
};

/** Coordinate the live map and its inspection tools without changing the shared simulation state. */
export default function TrafficDashboard() {
  const live = useLive();
  const { canControl, isAdmin, user } = useAuth();
  const [playbackBusy, setPlaybackBusy] = useState(false);
  const [playbackError, setPlaybackError] = useState('');
  const rows = live.vehicles?.rows || [];
  const [params] = useSearchParams();
  const requestedVehicle = params.get('follow'); // demo links: ?follow=eco | ?follow=ambulance | ?follow=<vehicle id>
  const { followId, follow } = live;
  const [tab, setTab] = usePersistentState('live-tab', 'overview');
  const [junction, setJunction] = usePersistentState('live-junction', null);
  const [analytics, setAnalytics] = useState({ mode: 'live', metric: 'vehicles' });
  const runId = live.nowPlaying?.current?.run_id ?? null;
  const [routeStore, setRouteStore] = usePersistentState('live-routes', null); // route explorer answer, for one run
  const routes = routeStore?.runId === runId ? routeStore.data : null;
  const setRoutes = (data) => setRouteStore(data ? { runId, data } : null);
  const [routeSel, setRouteSel] = usePersistentState('live-route-selected', 0);
  const [view, setViewState] = useState(() => {
    try {
      return localStorage.getItem(VIEW_STORAGE_KEY) === 'driver' ? 'driver' : 'map';
    } catch {
      return 'map';
    }
  });
  const setView = (v) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, v);
    } catch {
      /* per-viewer convenience only */
    }
  };
  const perspectiveVehicleId = live.myDrive?.active && live.myDrive.vid ? live.myDrive.vid : live.followId;
  // Hide the inspection tools below the map without losing their selections.
  const [panelHidden, setPanelHidden] = usePersistentState('live-panel-hidden', false);

  useEffect(() => {
    if (!requestedVehicle || followId || !rows.length) return;
    const pickBy = (bit) => rows.find((r) => (r[4] & bit) !== 0)?.[0];
    const id = requestedVehicle === 'eco' ? pickBy(FLAG.ECO) : requestedVehicle === 'ambulance' ? pickBy(FLAG.EMERGENCY)
      : rows.find((r) => r[0] === requestedVehicle)?.[0];
    if (id) follow(id);
  }, [requestedVehicle, followId, rows, follow]);

  const latest = live.latest;
  const tls = latest?.tls || {};
  const junctionIds = JUNCTION_ORDER.filter((id) => tls[id]).concat(Object.keys(tls).filter((id) => !JUNCTION_ORDER.includes(id)));
  const nowPlaying = live.nowPlaying;
  const running = Boolean(nowPlaying?.running) && nowPlaying?.lifecycle !== 'STOPPING';
  const connected = live.connection === 'connected';
  const paused = Boolean(nowPlaying?.playback?.paused);
  const canPlay = running && nowPlaying?.lifecycle === 'RUNNING'
    && (isAdmin || nowPlaying?.current?.started_by?.id === user.id);
  const canStart = !running && !nowPlaying?.continuing && ['STOPPED', 'FAILED'].includes(nowPlaying?.lifecycle);
  const finished = !running && live.status?.status === 'finished';
  const selectedSignal = tab === 'junction' ? tls[junction] : null;
  const selectedVehicle = tab === 'vehicle' && followId;
  const junctionQueues = Object.values(selectedSignal?.queues ?? {}).filter(isNum);
  const stale = live.connection !== 'connected' ? 'Not connected: the map is not being updated'
    : finished ? 'Run finished: the map shows its final state'
      : !running ? STALE[nowPlaying?.lifecycle] ?? STALE.STOPPED
      : nowPlaying?.playback?.paused ? `Paused: the map shows simulated second ${latest?.t ?? '–'} until the run is resumed` : null;

  const selectCar = (id) => {
    follow(id);
    if (id) {
      setTab('vehicle');
      setPanelHidden(false); // picking a car or junction asks for its details
    }
  };
  const selectJunction = (id) => {
    setJunction(id);
    if (id) {
      setTab('junction');
      setPanelHidden(false);
    }
  };

  const inspectMetric = (metric) => {
    setAnalytics({ mode: 'live', metric });
    document.getElementById('traffic-analytics-heading')?.focus();
  };

  /** Use playback commands for an active run. Start only when the gateway is idle. */
  async function controlPlayback() {
    setPlaybackBusy(true);
    setPlaybackError('');
    try {
      if (canPlay) {
        await (paused ? api.resume() : api.pause());
      } else if (canStart) {
        const entry = nowPlaying.current?.entry ?? (await api.options()).defaults;
        await api.startIfIdle(entry);
      }
    } catch (error) {
      setPlaybackError(error.message);
    } finally {
      setPlaybackBusy(false);
    }
  }

  return (
    <div className="live-page">
      <div className="dashboard-main">
        <section className="card map-card" aria-labelledby="map-h">
          <div className="card-head">
            <div className="simulation-toolbar">
              <h2 id="map-h">Live Intersection</h2>
              <div className="simulation-actions">
                <label className="intersection-select">Intersection
                  <select aria-label="Current intersection" value={junction || ''} onChange={event => selectJunction(event.target.value || null)}>
                    <option value="">All junctions</option>
                    {junctionIds.map(id => <option key={id} value={id}>{id}</option>)}
                  </select>
                </label>
                {canControl && (
                  <div className="simulation-actions" role="group" aria-label="Simulation controls">
                    {(canPlay || canStart) && <button type="button" className="btn primary"
                      disabled={!connected || playbackBusy} onClick={controlPlayback}>
                      {canPlay ? (paused ? 'Resume simulation' : 'Pause simulation') : 'Start new run'}
                    </button>}
                    <Link className="btn" to="/admin">Run controls</Link>
                  </div>
                )}
              </div>
            </div>
            <div className="view-switch" role="group" aria-label="View">
              <button type="button" className={`btn${view === 'map' ? ' primary' : ''}`} aria-pressed={view === 'map'}
                onClick={() => setView('map')}>Traffic control view</button>
              <button type="button" className={`btn${view === 'driver' ? ' primary' : ''}`} aria-pressed={view === 'driver'}
                onClick={() => setView('driver')}>Driver perspective</button>
            </div>
            <span className="small muted">
              {rows.length} vehicles{latest?.t != null ? ` · t = ${latest.t} s` : ''} · {view === 'map' ? 'select a car or a junction'
                : perspectiveVehicleId ? `seen from ${perspectiveVehicleId}` : 'select a vehicle first'}
            </span>
            <button type="button" className="btn panel-toggle" aria-expanded={!panelHidden} aria-controls="side-panel"
              onClick={() => setPanelHidden((h) => !h)}>
              <span className={panelHidden ? 'flip' : undefined} aria-hidden="true"><Icon name="chevron" /></span>
              {panelHidden ? 'Show details' : 'Hide details'}
            </button>
          </div>
          {playbackError && <div className="notice error" role="alert">{playbackError}</div>}
          {!panelHidden && (selectedSignal || selectedVehicle) && (
            <div className="map-selection">
              <div>
                <strong>{selectedSignal ? `Junction ${junction}` : `Vehicle ${selectedVehicle}`}</strong>
                <span className="small muted">{selectedSignal
                  ? [selectedSignal.phase && phaseName(selectedSignal.phase), junctionQueues.length > 0 && `${junctionQueues.reduce((sum, count) => sum + count, 0)} queued`].filter(Boolean).join(' · ')
                  : isNum(live.followed?.speed) ? `${fmt(live.followed.speed * 3.6, 0)} km/h` : 'Following on the map'}</span>
              </div>
              <button type="button" className="btn" onClick={() => document.getElementById(`tab-${tab}`)?.focus()}>Inspect details</button>
            </div>
          )}
          {view === 'driver' ? (
            <Suspense fallback={<div className="notice" role="status">Loading the 3D view…</div>}>
              <DriverView3D network={live.network} vehicles={live.vehicles} tlsState={latest?.tls} incidents={latest?.incidents}
                egoId={perspectiveVehicleId} detail={live.followed} drive={live.myDrive?.active ? live.myDrive.last : null} />
            </Suspense>
          ) : (
          <TrafficMap
            compactDetails
            network={live.network}
            vehicles={live.vehicles}
            tlsState={latest?.tls}
            zoneState={latest?.zone}
            edgeSpeeds={latest?.edge_speeds}
            incidents={latest?.incidents}
            evRoutes={latest?.ev_routes}
            followId={live.followId}
            onSelect={selectCar}
            selectedJunction={junction}
            onSelectJunction={selectJunction}
            stale={stale}
            routeOverlay={routes ? { routes: routes.routes, selected: routeSel } : null}
          />
          )}
        </section>
      </div>
      <section className="dashboard-overview" aria-labelledby="dashboard-overview-heading">
        <header className="dashboard-heading">
          <h2 id="dashboard-overview-heading">Traffic Overview</h2>
          <p>Track vehicle counts, waiting time, traffic flow and congestion during a run.</p>
        </header>
        <NowPlaying nowPlaying={nowPlaying} latest={latest} viewers={live.viewers} status={live.status} />
        {connected && !running && (!nowPlaying?.lifecycle || ['STOPPED', 'FAILED'].includes(nowPlaying.lifecycle)) && (
          <div className="dashboard-idle">
            {nowPlaying?.continuing ? <span>The scenario finished. A fresh run is starting for the next drive.</span>
              : finished ? <span>This run reached the end of the scenario. A new run starts from the beginning.</span>
              : canControl ? <span>Start a run to see moving traffic, signal changes and live measurements.</span>
              : <span>Live traffic appears when an operator starts a run.</span>}
            <button type="button" className="btn" onClick={() => {
              setAnalytics(previous => ({ ...previous, mode: 'results' }));
              document.getElementById('traffic-analytics-heading')?.focus();
            }}>View recorded results</button>
          </div>
        )}
        <TrafficMetrics latest={latest} running={running && connected} onInspect={inspectMetric} />
      </section>
      <div className="dashboard-details">
        <div className="side-panel" id="side-panel" hidden={panelHidden}>
          <div className="tabs" role="tablist" aria-label="Details">
            {DETAIL_TABS.map(([id, title]) => (
              <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls="side-tabpanel"
                className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{title}</button>
            ))}
          </div>
          <div key={tab} className="stack tab-enter" role="tabpanel" id="side-tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === 'overview' && (
              <>
                <EcoOverview eco={latest?.eco} onFollow={selectCar} />
                <ZonePanel zone={latest?.zone} />
                <IncidentList incidents={latest?.incidents} zone={latest?.zone} />
                <AmbulanceList ev={latest?.ev} routes={latest?.ev_routes} onFollow={selectCar} />
                <EventLog events={live.events} limit={10} filter={(k) => DASHBOARD_EVENTS.has(k)} />
              </>
            )}
            {tab === 'junction' && (
              <JunctionPanel ids={junctionIds} selected={junction} onSelect={setJunction} tlsState={tls} ev={latest?.ev}
                controller={nowPlaying?.current?.entry?.controller} />
            )}
            {tab === 'vehicle' && (
              <>
                {!live.myDrive?.active && (
                  <MyCarPanel followId={live.followId} detail={live.followed} rows={rows} tlsState={latest?.tls}
                    onFollow={live.follow} events={live.events} />
                )}
                <DrivePanel live={live} />
              </>
            )}
            {tab === 'routes' && (
              <RouteExplorer live={live} result={routes} onResult={(r) => { setRoutes(r); if (r) setView('map'); }}
                selected={routeSel} onSelect={setRouteSel} />
            )}
          </div>
        </div>
        <details className="network-details"><summary>More network metrics</summary>
          <StatusStrip latest={latest} network={live.network} running={running} />
        </details>
      </div>
      <Suspense fallback={<section className="card" role="status">Loading traffic analytics…</section>}>
        <DashboardAnalytics states={live.states} connection={live.connection} nowPlaying={nowPlaying} result={live.result}
          selection={analytics} onSelectionChange={setAnalytics} />
      </Suspense>
    </div>
  );
}
