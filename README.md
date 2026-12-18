# MASTYA - Belagavi City Corporation

Drain-health monitoring and early-warning dashboard. The backend is Flask with SQLite; the frontend is plain HTML, CSS and ES modules with no framework and no build step.

## Run

Quick start (one command; installs packages, starts the backend on `0.0.0.0:5000`, then starts the simulator): `bash MASTYA-NERUS-Urban/start.sh` (or `bash start.sh blockage` from inside `MASTYA-NERUS-Urban` for a different scenario).

Manual steps:
1. Install the Python dependencies: `python -m pip install -r MASTYA-NERUS-Urban/requirements.txt`
2. Start the backend from `MASTYA-NERUS-Urban`: `python -m backend.app`. It serves the frontend and API at `http://127.0.0.1:5000/`.
3. Feed telemetry from a second terminal in the same folder:
   `python -m simulation.sensor_simulator --scenario normal --interval 10`
   Scenarios: `normal`, `blockage`, `heavy_rain`, `critical`, `sensor_fault`, `recovery`. The simulator registers the six stations on first start. Use `--scenario blockage` to raise an alert on segment D03.
4. Open `http://127.0.0.1:5000/` in a current browser.

Leaflet, OpenStreetMap tiles and IBM Plex fonts load from CDNs. If tiles are unavailable, the map switches to the offline SVG street map with the same markers.

## Test accounts (local sign-in)

| Username | Password   | Role                  | Lands on            |
|----------|------------|-----------------------|---------------------|
| ops1     | ops123     | Control Room Operator | `#/ops/overview`    |
| eng1     | eng123     | Engineer / Supervisor | `#/eng/review`      |
| crew1    | crew123     | Field Crew (CR-01)    | `#/crew/tasks`      |
| admin1   | admin123   | System Admin          | `#/admin/sensors`   |

Sign-in is demo data kept in the frontend because the backend has no auth service yet. Role pages are guarded by the same local session. A session timeout notice appears after 10 minutes of inactivity; use "Test session timeout notice" in the user menu to see it at once.

## How the frontend talks to the backend

`frontend/js/api.js` is the only file that calls the API. It polls every 3 seconds and maps the backend records into the view state used by the pages:

- `GET /api/dashboard`, `/api/incidents`, `/api/workers`, `/api/analytics`, `/api/network` and `/api/telemetry/history/<station_id>` for the dashboard state.
- `POST /api/incidents/<id>/assign` when a crew is assigned to an incident.
- `POST /api/incidents/<id>/progress` for the crew task buttons (accept, on site, work complete). Work complete calls `POST /api/incidents/<id>/verify`; incidents waiting for verification are re-checked every 30 seconds until the recovery engine closes or reopens them.
- `GET /api/stations`, `POST /api/stations` and `PATCH /api/stations/<id>` for the admin station page.
- Default crews (Crew A, Crew B, ...) are created once with `POST /api/workers` when the backend has no workers.

If the backend cannot be reached, the connection banner appears and stations are shown as unknown.

## Routes

Public: `#/login`, `#/forbidden`, `#/404`

Control Room Operator: `#/ops/overview`, `#/ops/sensors`, `#/ops/sensors/:id`, `#/ops/incidents`, `#/ops/incidents/:id`, `#/ops/workorders`, `#/ops/forecast`, `#/ops/analytics`

Engineer / Supervisor: `#/eng/review`, `#/eng/hotspots`, `#/eng/reports`

Field Crew: `#/crew/tasks`, `#/crew/tasks/:id` (id is the incident ID), `#/crew/history`

System Admin: `#/admin/sensors`

A signed-in user can open only the pages of their own role. Any other role page redirects to `#/forbidden`. Unknown addresses go to `#/404`. Signed-out users are always sent to `#/login`.

## Frontend files

| File | Purpose |
|------|---------|
| `frontend/index.html` | Page shell and CDN links |
| `frontend/css/app.css` | Styles |
| `frontend/js/api.js` | Backend client and state mapping |
| `frontend/js/auth.js` | Demo accounts and role list |
| `frontend/js/store.js` | Subscribes to the API, keeps notifications, selectors |
| `frontend/js/util.js` | Formatting and small DOM helpers |
| `frontend/js/ui.js` | Badges, lamps, tables, SVG charts, timeline, modal, toasts |
| `frontend/js/map.js` | Leaflet map, offline SVG map, markers and legend |
| `frontend/js/app.js` | Shell, navigation, router, session timeout |
| `frontend/js/pages/ops.js` | Operator pages |
| `frontend/js/pages/eng.js` | Engineer pages |
| `frontend/js/pages/crew.js` | Field crew pages |
| `frontend/js/pages/admin.js` | Station admin page |

Backend notes: stations are `BLG-S01` to `BLG-S06`, stretches are `D01` to `D05` from `simulation/drainage_network.json`. Ward outlines, area labels and offline roads on the map are illustrative, not survey data. Backend stations use a single "Demo Ward" in the prototype topology.

## Status colours and shape cues

| Status | Colour | Badge shape | Lamp mark | Stretch line |
|--------|--------|-------------|-----------|--------------|
| Problem | red `#C62828` | triangle | `!` | solid, pulsing |
| Under work | amber `#E08A00` | diamond | two bars | dashed |
| Fixed / OK | green `#2E7D32` | circle | check | solid |
| Unknown / Offline | grey `#78909C` | hollow square | `?` | dotted |

Status colours are used only for status. Every status also has a text label and a shape.

## Accessibility notes

- Keyboard navigation works throughout. There is a skip link, focus is visible, and tables use real headers with `aria-sort`.
- Map stations and alerts can be reached with the keyboard. In the offline map, arrow keys pan and plus/minus keys zoom.
- Animation (pulsing stretch and ring) is switched off for users who prefer reduced motion.
- The weekly report has a print stylesheet. Use "Print report" on `#/eng/reports`.
