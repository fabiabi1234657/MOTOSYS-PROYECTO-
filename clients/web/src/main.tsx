import { bikeCredit, bikeImage, licenseUrl, panelIcon } from '../../shared/moto-visuals.ts';
import { WorkshopDirectory } from './workshop-directory.tsx';
import { workshopProfileDefaults } from '../../shared/workshop-directory.ts';
import { MotoIcon, webBikeImage } from './moto-visuals.tsx';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { FormEvent } from 'react';
import { ApiError, createApi } from '../../shared/api.ts';
import type { Account, Session } from '../../shared/api.ts';
import { accountPanels, prepare } from '../../shared/features.ts';
import type { Action, Field } from '../../shared/features.ts';
import { findCatalogModel, oilReviewSuggestion, colombianDate, documentDownload, documentName, monthlyExpenses, monthTitle, shiftMonth, canAutoRun, optionLabel, availability, catalogChoices, distance, fixedContext, loadBikeInsights, missingContext, operationValues, otherModel, pesos, readableDate, recommendationSource, resultFields, shortcuts, showRegistrationField, predictionStatus } from '../../shared/garage.ts';
import type { Bike, BikeInsights, CatalogModel, Workshop } from '../../shared/garage.ts';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/jetbrains-mono/400.css';
import './style.css';

const csrf = () => document.cookie.split('; ').find(value => value.startsWith('__Host-motosys-csrf='))?.split('=')[1] ?? '';
const api = createApi('', undefined, csrf);
const roleNames = { RIDER: 'Motociclista', WORKSHOP_ADMIN: 'Administración de taller', SUPER_ADMIN: 'Superadministración' };
type AuthMode = 'login' | 'register' | 'recover' | 'reset' | 'oidc';

const accessActions: Record<AuthMode, Action> = {
  login: {
    id: 'login', label: 'Iniciar sesión', path: '/api/core/auth/login', method: 'POST',
    fields: [
      { name: 'email', label: 'Correo electrónico', type: 'email' },
      { name: 'password', label: 'Contraseña', type: 'password' },
      { name: 'totp', label: 'Código TOTP (si está habilitado)', optional: true },
    ],
  },
  register: {
    id: 'register', label: 'Crear cuenta', path: '/api/core/auth/register', method: 'POST',
    fields: [
      { name: 'email', label: 'Correo electrónico', type: 'email' },
      { name: 'password', label: 'Contraseña (mínimo 15 caracteres)', type: 'password' },
    ],
  },
  recover: {
    id: 'recover', label: 'Enviar enlace', path: '/api/core/auth/password-reset/request', method: 'POST',
    fields: [{ name: 'email', label: 'Correo electrónico', type: 'email' }],
  },
  reset: {
    id: 'reset', label: 'Actualizar contraseña', path: '/api/core/auth/password-reset/confirm', method: 'POST',
    fields: [{ name: 'password', label: 'Contraseña nueva', type: 'password' }],
  },
  oidc: {
    id: 'oidc', label: 'Verificar código', path: '/api/core/auth/oidc/mfa', method: 'POST',
    fields: [{ name: 'code', label: 'Código TOTP' }],
  },
};

function isValidEmail(value: string): boolean {
  if (value.length > 254 || /\s/.test(value)) {
    return false;
  }
  const atIndex = value.indexOf('@');
  if (atIndex <= 0 || atIndex !== value.lastIndexOf('@')) {
    return false;
  }
  const domain = value.slice(atIndex + 1);
  const dotIndex = domain.indexOf('.');
  return dotIndex > 0 && dotIndex < domain.length - 1 && !domain.includes('..');
}

function getAutoComplete(field: Field, actionId: string): string | undefined {
  if (field.type === 'password') {
    return actionId === 'login' ? 'current-password' : 'new-password';
  }
  if (field.type === 'email') {
    return 'email';
  }
  return undefined;
}

function getRowKey(record: unknown, index: number): string {
  if (record && typeof record === 'object') {
    const obj = record as Record<string, unknown>;
    const candidate = obj.id ?? obj.event_id ?? obj.eventId ?? obj.plate ?? obj.sku;
    if (typeof candidate === 'string' || typeof candidate === 'number') {
      return String(candidate);
    }
  }
  return 'row-' + JSON.stringify(record) + '-' + index;
}

function getInitialAuthMode(resetToken: string | null): AuthMode {
  if (resetToken) {
    return 'reset';
  }
  if (new URLSearchParams(location.search).get('oidc') === 'mfa') {
    return 'oidc';
  }
  return 'login';
}

function buildAuthPayload(mode: AuthMode, body: object | undefined, resetToken: string | null): object {
  if (mode === 'login') {
    return { ...body, client: 'web' };
  }
  if (mode === 'reset') {
    return { ...body, token: resetToken };
  }
  return { ...body };
}

type FormProps = Readonly<{
  motorcycle?: Bike;
  loadProfile?: (id: string) => Promise<Record<string, string>>;
  action: Action;
  defaults?: Record<string, string>;
  catalog?: CatalogModel[];
  onRun: (path: string, body?: object) => Promise<void>;
}>;

function renderFieldInput(
  field: Field,
  actionId: string,
  value: string,
  inputProps: { id: string; 'aria-invalid': boolean; 'aria-describedby': string | undefined },
  onChangeValue: (next: string) => void,
  onSelectFile: (next: File | undefined) => void,
) {
  if (field.options) {
    return (
      <select {...inputProps} value={value} onChange={e => onChangeValue(e.target.value)}>
        <option value="">Seleccionar</option>
        {field.options.map(option => <option key={option} value={option}>{optionLabel(option)}</option>)}
      </select>
    );
  }
  if (field.type === 'file') {
    return <input {...inputProps} type="file" onChange={e => onSelectFile(e.target.files?.[0])} />;
  }
  return (
    <input
      {...inputProps}
      value={value}
      type={field.type === 'decimal' ? 'text' : field.type ?? 'text'}
      inputMode={field.type === 'decimal' ? 'decimal' : undefined}
      autoComplete={getAutoComplete(field, actionId)}
      onChange={e => onChangeValue(e.target.value)}
    />
  );
}

function Form({ action, defaults = {}, catalog = [], motorcycle, loadProfile, onRun }: FormProps) {
  const [values, setValues] = useState(defaults);
  const reviewInterval = values.partType === 'Aceite' ? oilReviewSuggestion(catalog, motorcycle) : undefined;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [notice, setNotice] = useState('');
  const [catalogMake, setCatalogMake] = useState('');
  const [catalogModel, setCatalogModel] = useState('');
  const useCatalog = action.id === 'create' && catalog.length > 0;
  const choices = catalogChoices(catalog, catalogMake);
  const autoRunnable = canAutoRun(action, defaults);

  useEffect(() => {
    if (!loadProfile || !defaults.workshopId) return;
    let active = true;
    setBusy(true);
    void loadProfile(defaults.workshopId).then(profile => {
      if (active) setValues(previous => ({ ...profile, ...previous }));
    }).catch(() => {
      if (active) setNotice('No se pudo cargar la ficha guardada.');
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!autoRunnable || missingContext(action, defaults)) {
      return;
    }
    const request = prepare(action, operationValues(action, defaults));
    if (Object.keys(request.errors).length) {
      return;
    }
    let active = true;
    setBusy(true);
    setNotice('');
    void onRun(request.path, request.body)
      .then(() => {
        if (active) setNotice('Datos actualizados.');
      })
      .catch(error => {
        if (active) setNotice(error instanceof Error ? error.message : 'La consulta falló.');
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => { active = false; };
  }, [action.id, autoRunnable]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current || missingContext(action, values)) {
      return;
    }
    const multipart = file ? new FormData() : undefined;
    if (file) {
      multipart?.append('file', file);
    }
    const request = prepare(action, operationValues(action, values), multipart);
    for (const field of action.fields ?? []) {
      const value = values[field.name] ?? '';
      if (field.type === 'email' && value && !isValidEmail(value)) {
        request.errors[field.name] = 'Escribe un correo válido.';
      }
      if (field.type === 'password' && ['register', 'reset'].includes(action.id) && value.length < 15) {
        request.errors[field.name] = 'Usa al menos 15 caracteres.';
      }
      if (['totp', 'code'].includes(field.name) && value && !/^\d{6}$/.test(value)) {
        request.errors[field.name] = 'Escribe los seis dígitos.';
      }
    }
    setErrors(request.errors);
    if (Object.keys(request.errors).length) {
      setNotice('Revisa los campos marcados.');
      document.getElementById('field-' + Object.keys(request.errors)[0])?.focus();
      return;
    }
    if (action.method === 'DELETE' && !window.confirm('¿Eliminar esta motocicleta?')) {
      return;
    }
    lock.current = true;
    setBusy(true);
    setNotice('');
    try {
      await onRun(request.path, request.body);
      setNotice(action.method ? 'Operación completada.' : 'Consulta completada.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'La solicitud falló.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const idleLabel = autoRunnable ? 'Actualizar datos' : action.label;
  const submitLabel = busy ? 'Procesando…' : idleLabel;

  return (
    <form noValidate onSubmit={submit} className="form" aria-busy={busy}>
      {useCatalog && (
        <>
          <label className="field">Marca del catálogo
            <select value={catalogMake} onChange={event => {
              const make = event.target.value;
              setCatalogMake(make);
              setCatalogModel('');
              setValues(previous => ({ ...previous, make: make === otherModel ? '' : make, model: '' }));
            }}>
              <option value="">Seleccionar marca</option>
              {choices.makes.map(make => <option key={make}>{make}</option>)}
            </select>
          </label>
          {!!catalogMake && catalogMake !== otherModel && (
            <fieldset className="catalog-models">
              <legend>Modelo del catálogo</legend>
              <div className="catalog-model-grid">
                {choices.models.map(model => {
                  const entry = findCatalogModel(catalog, { make: catalogMake, model });
                  const image = bikeImage(catalogMake, model, entry?.segment);
                  const credit = bikeCredit(image);
                  return (
                    <div className="catalog-card" key={model}>
                      <label>
                        <input type="radio" name="catalog-model" checked={catalogModel === model} onChange={() => {
                          setCatalogModel(model);
                          setValues(previous => ({ ...previous, model: model === otherModel ? '' : model }));
                        }} />
                        <img src={webBikeImage(image)} alt="" width={120} height={72} loading="lazy" />
                        <span>{model}</span>
                      </label>
                      {credit && <PhotoCredit credit={credit} />}
                    </div>
                  );
                })}
              </div>
            </fieldset>
          )}
        </>
      )}
      {(action.fields ?? []).filter(field => !fixedContext(field.name, defaults)
        && (field.name !== 'partName' || values.partType === 'Otra pieza')
        && (!useCatalog || showRegistrationField(field.name, catalogMake, catalogModel))).map(field => {
        const inputProps = {
          id: 'field-' + field.name,
          'aria-invalid': Boolean(errors[field.name]),
          'aria-describedby': errors[field.name] ? 'error-' + field.name : undefined,
        };
        return (
          <div className="field" key={field.name}>
            <label htmlFor={inputProps.id}>{field.label}{field.optional ? ' · opcional' : ''}</label>
            {renderFieldInput(
              field,
              action.id,
              values[field.name] ?? '',
              inputProps,
              next => setValues({ ...values, [field.name]: next }),
              setFile,
            )}
            {field.name === 'reviewDueAt' && <small>Indica una fecha, un kilometraje o ambos. Si llenas ambos, el primer límite genera el aviso.</small>}
            {field.name === 'compatibility' && <small>Ejemplo: Honda | CB125F | 2024; Honda | CB125F | 2025</small>}
            {field.name === 'reviewKilometers' && !!reviewInterval && motorcycle &&
              <button type="button" onClick={() => setValues(previous => ({
                ...previous, reviewKilometers: String(motorcycle.odometer_km + reviewInterval),
              }))}>Usar referencia de catálogo (+{distance(reviewInterval)})</button>}
            {errors[field.name] && <small id={'error-' + field.name}>{errors[field.name]}</small>}
          </div>
        );
      })}
      {missingContext(action, values) && <p className="status">{missingContext(action, values)}</p>}
      <button type="submit" className="primary" aria-busy={busy} disabled={busy || Boolean(missingContext(action, values))}>
        {submitLabel}
      </button>
      <p className="status" role="status" aria-live="polite">{notice}</p>
    </form>
  );
}

type ResultsProps = Readonly<{ data: unknown; motorcycle: string; download: (path: string, name: string) => void }>;

function Results({ data, motorcycle, download }: ResultsProps) {
  if (data === undefined) {
    return null;
  }
  const rows = Array.isArray(data) ? data : [data];
  if (!rows.length) {
    return <div className="empty">Sin registros para esta consulta.</div>;
  }
  return (
    <div className="results">
      {rows.map((record, index) => (
        <dl key={getRowKey(record, index)}>
          {resultFields(record).map(field => (
            <div key={field.key}>
              <dt>{field.label}</dt>
              <dd className={field.badge ? 'result-badge ' + field.badge.toLowerCase() : undefined}>{field.value}</dd>
            </div>
          ))}
          <DocumentLink path={documentDownload(motorcycle, record)} name={documentName(record)} download={download} />
        </dl>
      ))}
    </div>
  );
}

function DocumentLink({ path, name, download }: Readonly<{ path: string; name: string; download: (path: string, name: string) => void }>) {
  if (!path) {
    return null;
  }
  return <div><dt>Archivo</dt><dd><button type="button" onClick={() => download(path, name)}><MotoIcon name="download" /> Descargar</button></dd></div>;
}

async function downloadFile(path: string, name: string) {
  const blob = await api<Blob>(path, 'GET', undefined, undefined, true);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Expenses({ revision }: Readonly<{ revision: number }>) {
  const [month, setMonth] = useState(() => colombianDate().slice(0, 7));
  const [rows, setRows] = useState<Awaited<ReturnType<typeof monthlyExpenses>>>();
  const [attempt, retry] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    setRows(undefined);
    setError(false);
    void monthlyExpenses(api, month).then(value => {
      if (active) { setRows(value); }
    }).catch(() => {
      if (active) { setError(true); }
    });
    return () => { active = false; };
  }, [month, revision, attempt]);
  const total = rows?.reduce((sum, row) => sum + row.amount, 0) ?? 0;
  return (
    <section className="expenses" aria-label="Resumen mensual de gastos">
      <header className="expense-hero">
        <div>
          <h2>Gastos del mes</h2>
          <p className="expense-total">{rows ? pesos(total) : '—'}</p>
        </div>
        <div className="expense-month">
          <button type="button" aria-label="Mes anterior" onClick={() => setMonth(value => shiftMonth(value, -1))}>‹</button>
          <strong>{monthTitle(month)}</strong>
          <button type="button" aria-label="Mes siguiente" disabled={month >= colombianDate().slice(0, 7)}
            onClick={() => setMonth(value => shiftMonth(value, 1))}>›</button>
        </div>
      </header>
      <div className="expense-body" aria-busy={!rows && !error}>
        {error && <div className="expense-recovery"><p role="status">No se pudieron cargar los gastos.</p>
          <button type="button" onClick={() => retry(value => value + 1)}>Reintentar</button></div>}
        {!rows && !error && <p role="status">Consultando gastos…</p>}
        {rows?.length === 0 && <p>Este mes todavía no tiene gastos registrados.</p>}
        {!!rows?.length && <h3>Por categoría</h3>}
        {rows?.map(row => (
          <div key={row.category} className="expense-row">
            <div className="expense-label"><span>{row.category}</span><strong>{pesos(row.amount)}</strong></div>
            <progress aria-hidden="true" value={row.amount} max={Math.max(rows[0].amount, 1)} />
          </div>
        ))}
      </div>
    </section>
  );
}

function PhotoCredit({ credit }: Readonly<{ credit: NonNullable<ReturnType<typeof bikeCredit>> }>) {
  return <span className="bike-credit"><a href={credit.source} target="_blank" rel="noreferrer">{credit.author}</a>
    {' · '}<a href={licenseUrl(credit.version)} target="_blank" rel="noreferrer">CC BY-SA {credit.version}</a></span>;
}

function BikeSummary({ bike, insights, segment, onShortcut }: Readonly<{
  bike: Bike;
  insights?: BikeInsights;
  segment?: string;
  onShortcut: (item: (typeof shortcuts)[number]) => void;
}>) {
  const image = bikeImage(bike.make, bike.model, segment);
  const credit = bikeCredit(image);
  const recommendation = insights?.recommendation;
  const source = recommendationSource(recommendation);
  return (
    <section className="bike-summary" aria-label="Mi Moto" id="bike-summary" tabIndex={-1}>
      <div className="bike-overview">
        <div className="bike-reading">
          <div className="bike-summary-head">
            <h2>Mi Moto</h2>
            <p className="bike-identity"><strong>{bike.plate}</strong> {bike.make} {bike.model}</p>
          </div>
          <dl className="bike-metrics">
            <div><dt>Odómetro actual</dt><dd>{distance(bike.odometer_km)}</dd></div>
            <div aria-busy={!insights}><dt>Gasto acumulado</dt><dd>{insights?.tco ? pesos(insights.tco.tco_cop) : availability(Boolean(insights))}</dd></div>
            <div aria-busy={!insights}><dt>Próximo mantenimiento estimado</dt><dd>{recommendation
              ? readableDate(recommendation.next_maintenance_date) + ' · ' + pesos(recommendation.expected_cost_cop)
              : predictionStatus(Boolean(insights))}</dd>
              {source && <small>{source}</small>}
            </div>
          </dl>
          <div className="bike-shortcuts">
            {shortcuts.map(item => <button type="button" key={item.id} onClick={() => onShortcut(item)}>
              <MotoIcon name={item.id} />{item.label}
            </button>)}
          </div>
        </div>
        <figure className="bike-portrait">
          <img src={webBikeImage(image)} alt="" width={540} height={340} />
          <figcaption>{credit ? <PhotoCredit credit={credit} /> : 'Silueta de referencia'}</figcaption>
        </figure>
      </div>
    </section>
  );
}

function App() {
  const [account, setAccount] = useState<Account>();
  const [checking, setChecking] = useState(true);
  const [screen, setScreen] = useState('vehicles');
  const [choice, setChoice] = useState('');
  const [data, setData] = useState<unknown>();
  const eventRetries = useRef(new Map<string, string>());
  const downloadLock = useRef(false);
  const [bikes, setBikes] = useState<Bike[]>([]);
  const [bike, setBike] = useState('');
  const [catalog, setCatalog] = useState<CatalogModel[]>([]);
  const [workshops, setWorkshops] = useState<Workshop[]>([]);
  const [workshop, setWorkshop] = useState('');
  const [shortcut, setShortcut] = useState('');
  const [insights, setInsights] = useState<BikeInsights>();
  const [insightRevision, setInsightRevision] = useState(0);
  const [garageStatus, setGarageStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [status, setStatus] = useState('');
  const resetToken = useRef(new URLSearchParams(location.hash.slice(1)).get('token'));
  const [mode, setMode] = useState<AuthMode>(() => getInitialAuthMode(resetToken.current));

  useEffect(() => {
    if (location.hash) {
      history.replaceState(null, '', location.pathname + location.search);
    }
    if (!csrf()) {
      setChecking(false);
      return;
    }
    api<Session>('/api/core/auth/session')
      .then(x => setAccount(x.account))
      .catch(error => {
        if (!(error instanceof ApiError) || error.status !== 401) {
          setStatus('No se pudo consultar la sesión.');
        }
      })
      .finally(() => setChecking(false));
  }, []);

  async function loadBikes() {
    const list = await api<Bike[]>('/api/core/motorcycles');
    setBikes(list);
    setBike(old => (list.some(x => x.id === old) ? old : list[0]?.id ?? ''));
    setGarageStatus('ready');
  }

  async function checkGarage() {
    setGarageStatus('loading');
    try {
      await loadBikes();
    } catch {
      setGarageStatus('error');
    }
  }

  useEffect(() => {
    if (account) {
      void checkGarage();
    }
  }, [account]);

  useEffect(() => {
    if (!account) {
      setCatalog([]);
      return;
    }
    let current = true;
    void api<CatalogModel[]>('/api/analytics/catalog')
      .then(rows => { if (current) { setCatalog(rows); } })
      .catch(() => {});
    return () => { current = false; };
  }, [account]);

  async function loadWorkshops(preferred?: string) {
    const rows = await api<Workshop[]>('/api/core/workshops');
    setWorkshops(rows);
    setWorkshop(current => preferred || (rows.some(row => row.id === current) ? current : rows[0]?.id ?? ''));
  }

  useEffect(() => {
    if (account && account.role !== 'RIDER') {
      void loadWorkshops(account.workshopId).catch((error: Error) => setStatus(error.message));
    }
  }, [account]);

  useEffect(() => {
    setInsights(undefined);
    if (!account || !bike) {
      return;
    }
    let current = true;
    void loadBikeInsights(api, bike).then(value => { if (current) setInsights(value); });
    return () => { current = false; };
  }, [account, bike, insightRevision]);

  function navigate(id: string) {
    setShortcut('');
    setScreen(id);
    setChoice('');
    setData(undefined);
    setStatus('');
  }

  if (checking) {
    return <main className="loading" role="status">Comprobando sesión…</main>;
  }

  if (!account) {
    return (
      <main className="auth-shell">
        <aside className="showcase">
          <Brand />
          <div>
            <p className="eyebrow">TU GARAJE DIGITAL</p>
            <h1>Tu moto,<br />al día.</h1>
            <p>Consulta tu historial y organiza gastos, documentos y próximos servicios.</p>
          </div>
        </aside>
        <section className="signin">
          <div className="mobile-brand"><Brand /></div>
          <p className="eyebrow">ACCESO A MOTOSYS</p>
          <h2>{{ login: 'Iniciar sesión', register: 'Crear cuenta', recover: 'Recuperar contraseña', reset: 'Nueva contraseña', oidc: 'Segundo factor' }[mode]}</h2>
          <Form
            key={mode}
            action={accessActions[mode]}
            onRun={async (path, body) => {
              const payload = buildAuthPayload(mode, body, resetToken.current);
              const result = await api<Session>(path, 'POST', payload);
              if (mode === 'login' || mode === 'oidc') {
                setStatus('');
                setAccount(result.account);
                history.replaceState(null, '', '/');
              }
              if (mode === 'register' || mode === 'reset') {
                setMode('login');
                setStatus('Cuenta actualizada. Inicia sesión.');
              }
              if (mode === 'recover') {
                setStatus('Si la cuenta es elegible, recibirá un enlace de recuperación.');
              }
            }}
          />
          <p role="status" aria-live="polite">{status}</p>
          {mode === 'login' ? (
            <>
              <div className="providers">
                {['Google', 'Microsoft', 'Dev'].map(provider => (
                  <a key={provider} href={'/api/core/auth/oidc/' + provider.toLowerCase() + '/start?ui=1'}>{provider}</a>
                ))}
              </div>
              <div className="switch">
                <button type="button" onClick={() => setMode('register')}>Crear cuenta</button>
                <button type="button" onClick={() => setMode('recover')}>Olvidé mi contraseña</button>
              </div>
            </>
          ) : (
            <button type="button" className="linklike" onClick={() => setMode('login')}>Volver al inicio</button>
          )}
        </section>
      </main>
    );
  }

  const menu = accountPanels(account);
  const panel = menu.find(p => p.id === screen) ?? menu[0];
  const emptyGarage = garageStatus === 'ready' && bikes.length === 0;
  const actions = panel.actions.filter(a => !emptyGarage || !a.fields?.some(field => field.name === 'motorcycleId'));
  const action = actions.find(a => a.id === choice) ?? actions[0];
  const canRegisterBike = panel.actions.some(item => item.id === 'create');
  const firstRegistration = panel.id === 'vehicles' && emptyGarage && canRegisterBike && action?.id === 'create';
  const activeBike = bikes.find(item => item.id === bike);
  const bikeSegment = findCatalogModel(catalog, activeBike)?.segment;
  const activeShortcut = shortcuts.find(item => item.id === shortcut);

  async function handleLogout() {
    try {
      await api('/api/core/auth/logout', 'POST');
    } catch {
      // The local sign-out still applies if the server is unreachable.
    } finally {
      document.cookie = '__Host-motosys-csrf=; Max-Age=0; Path=/; Secure; SameSite=Lax';
      eventRetries.current.clear();
      setAccount(undefined);
      setData(undefined);
      setBikes([]);
      setGarageStatus('loading');
      setBike('');
      setWorkshops([]);
      setWorkshop('');
      navigate('vehicles');
    }
  }

  return (
    <div className="dashboard">
      <a className="skip" href="#content">Saltar al contenido</a>
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Módulos">
          {menu.map(p => (
            <button type="button" key={p.id} aria-current={p.id === panel.id ? 'page' : undefined} onClick={() => navigate(p.id)}>
              <MotoIcon name={panelIcon(p.id)} />
              {p.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-base">
          <span>{roleNames[account.role]}</span>
          <button type="button" onClick={() => void handleLogout()}>Cerrar sesión</button>
        </div>
      </aside>
      <main id="content" className="content">
        <header>
          <div>
            <p className="eyebrow">PANEL · {roleNames[account.role]}</p>
            <h1>{panel.label}</h1>
          </div>
          {bikes.length > 0 && <label className="vehicle-picker">
            Motocicleta activa
            <select value={bike} onChange={e => { setBike(e.target.value); setData(undefined); }}>
              <option value="">Seleccionar</option>
              {bikes.map(x => <option key={x.id} value={x.id}>{x.plate} · {x.make} {x.model}</option>)}
            </select>
          </label>}
          {account.role !== 'RIDER' && (panel.id === 'workshop' || panel.id === 'admin') && (
            <label className="vehicle-picker">
              Taller activo
              <select value={workshop} onChange={event => { setWorkshop(event.target.value); setData(undefined); }}>
                <option value="">Seleccionar taller</option>
                {workshops.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
        </header>
        {panel.id === 'vehicles' && garageStatus === 'loading' && <p role="status">Cargando garaje…</p>}
        {panel.id === 'vehicles' && garageStatus === 'error' && (
          <section className="detail">
            <p role="status">No pudimos cargar tu garaje.</p>
            <button type="button" onClick={() => void checkGarage()}>Reintentar</button>
          </section>
        )}
        {panel.id === 'vehicles' && emptyGarage && !canRegisterBike && (
          <p role="status">Todavía no hay motos asignadas a tu taller.</p>
        )}
        {panel.id === 'vehicles' && emptyGarage && canRegisterBike && !firstRegistration && (
          <section className="detail garage-welcome" aria-labelledby="garage-welcome-title">
            <MotoIcon name={panelIcon('vehicles')} />
            <h2 id="garage-welcome-title" tabIndex={-1}>Agrega tu primera moto</h2>
            <p>Registra tu moto para llevar su kilometraje, gastos y mantenimientos en un mismo lugar.</p>
            <button type="button" className="primary" onClick={() => {
              setChoice('create');
              setData(undefined);
              requestAnimationFrame(() => document.getElementById('operation-title')?.focus());
            }}>Registrar mi primera moto</button>
          </section>
        )}
        {panel.id === 'vehicles' && activeBike && (
          <BikeSummary key={bike} bike={activeBike} insights={insights} segment={bikeSegment}
            onShortcut={item => {
              setShortcut(item.id);
              setChoice(item.action);
              setData(undefined);
              requestAnimationFrame(() => document.getElementById('operation-title')?.focus());
            }} />
        )}
        {panel.id === 'analytics' && <Expenses revision={insightRevision} />}
        {panel.id === 'directory' && <WorkshopDirectory key={bike} api={api} motorcycle={activeBike} />}
        {action && (panel.id !== 'vehicles' || garageStatus === 'ready' && (!emptyGarage || firstRegistration)) && <div className="workspace">
          <nav aria-label="Acciones" className="actions">
            {firstRegistration && <button type="button" onClick={() => {
              navigate('vehicles');
              requestAnimationFrame(() => document.getElementById('garage-welcome-title')?.focus());
            }}>Volver al garaje</button>}
            {!firstRegistration && actions.map(a => (
              <button type="button" aria-pressed={a.id === action.id} key={a.id} onClick={() => { setShortcut(''); setChoice(a.id); setData(undefined); }}>
                {a.label}
              </button>
            ))}
          </nav>
          <section className="detail" key={[panel.id, action.id, shortcut].join(':')}>
            <h2 id="operation-title" tabIndex={-1}>{firstRegistration ? 'Registrar mi primera moto' : activeShortcut?.label ?? action.label}</h2>
            <Form
              key={[action.id, bike, workshop, shortcut].join(':')}
              action={action}
              catalog={catalog}
              motorcycle={activeBike}
              loadProfile={action.id === 'shop-profile-save' ? id => workshopProfileDefaults(api, id) : undefined}
              defaults={{ motorcycleId: bike, workshopId: workshop, occurredAt: colombianDate(), partPosition: 'General',
                ...(action.id === 'edit' && activeBike ? { plate: activeBike.plate, make: activeBike.make,
                  model: activeBike.model, modelYear: activeBike.model_year?.toString() ?? '' } : {}),
                ...activeShortcut?.values }}
              onRun={async (path, body) => {
                const fingerprint = action.event ? JSON.stringify([path, body]) : '';
                let key = eventRetries.current.get(fingerprint);
                if (fingerprint && !key) {
                  key = crypto.randomUUID();
                  eventRetries.current.set(fingerprint, key);
                }
                const response = await api(path, action.method, body, key, Boolean(action.binary));
                if (fingerprint) {
                  eventRetries.current.delete(fingerprint);
                }
                if (action.binary) {
                  const url = URL.createObjectURL(response as Blob);
                  const download = document.createElement('a');
                  download.href = url;
                  download.download = action.binary;
                  download.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                } else {
                  setData(response);
                }
                if (action.event) {
                  setInsightRevision(previous => previous + 1);
                }
                if (action.id === 'shop-add') {
                  await loadWorkshops();
                }
                if (['create', 'edit', 'delete', 'odo'].includes(action.id)) {
                  await loadBikes();
                  if (firstRegistration) {
                    navigate('vehicles');
                    requestAnimationFrame(() => document.getElementById('bike-summary')?.focus());
                  }
                }
              }}
            />
            <p role="status" aria-live="polite">{status}</p>
            <Results data={data} motorcycle={bike} download={(path, name) => {
              if (downloadLock.current) { return; }
              downloadLock.current = true;
              void downloadFile(path, name).catch(error => setStatus((error as Error).message))
                .finally(() => { downloadLock.current = false; });
            }} />
          </section>
        </div>}
      </main>
    </div>
  );
}

function Brand() {
  return <div className="brand"><img src="/motosys.svg" alt="" width="42" height="42" /><span>MotoSys</span></div>;
}

createRoot(document.getElementById('root')!).render(<App />);
