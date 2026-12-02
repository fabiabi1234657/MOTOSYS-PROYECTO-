import { bikeCredit, bikeImage, licenseUrl, panelIcon } from '../shared/moto-visuals';
import type { BikeImage, MotoIconName } from '../shared/moto-visuals';
import { bikeImages, motoIcons } from './moto-visuals';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Animated, BackHandler, Easing, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import * as Picker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useFonts } from 'expo-font';
import { Inter_400Regular, Inter_700Bold } from '@expo-google-fonts/inter';
import { findCatalogModel } from '../shared/garage.ts';
import { ApiError, createApi, serverOrigin } from '../shared/api.ts';
import type { Account, Api, Session } from '../shared/api.ts';
import { accountPanels, prepare } from '../shared/features.ts';
import { WorkshopDirectory } from './workshop-directory.tsx';
import { workshopProfileDefaults } from '../shared/workshop-directory.ts';
import type { Action, Field } from '../shared/features.ts';
import { colombianDate, documentDownload, documentName, monthlyExpenses, monthTitle, shiftMonth, canAutoRun, optionLabel, availability, catalogChoices, distance, fixedContext, loadBikeInsights, missingContext, oilReviewSuggestion, operationValues, otherModel, pesos, readableDate, recommendationSource, resultFields, shortcuts, showRegistrationField, predictionStatus } from '../shared/garage.ts';
import type { Bike, BikeInsights, CatalogModel, Workshop } from '../shared/garage.ts';
import { replay } from './offline';
import type { Pending } from './offline';

const ink = '#0F172A', white = '#F8FAFC', amber = '#F59E0B';
const roles = { RIDER: 'Motociclista', WORKSHOP_ADMIN: 'Administración de taller', SUPER_ADMIN: 'Superadministración' };
type NativeSession = { token: string; account: Account };
type Mode = 'login' | 'register' | 'recover' | 'reset' | 'oidc';
type OidcGrant = { ticket: string; requiresMfa: boolean };
const access: Record<Mode, string> = {
  login: 'Iniciar sesión', register: 'Crear cuenta', recover: 'Enviar recuperación',
  reset: 'Cambiar contraseña', oidc: 'Completar acceso federado',
};
const prefs = 'motosys.origin';
const dailyShortcuts = [
  ...shortcuts.filter(item => item.id !== 'oil'),
  { id: 'maintenance', action: 'event', label: 'Registrar mantenimiento', values: { kind: 'MAINTENANCE' } },
  { id: 'expense', action: 'event', label: 'Registrar otro gasto', values: { kind: 'EXPENSE' } },
] as const;

type GarageView = 'home' | 'fleet' | 'motorcycle';

const sections: Record<string, { label: string }> = {
  vehicles: { label: 'Garaje' },
  documents: { label: 'Alertas' },
  analytics: { label: 'Datos' },
  directory: { label: 'Talleres' },
  workshop: { label: 'Taller' },
  admin: { label: 'Admin' },
  account: { label: 'Cuenta' },
};

const MotionContext = createContext(false);

function useMotionPreference() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', reduced => {
      changed = true;
      setEnabled(!reduced);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (active && !changed) {
        setEnabled(!reduced);
      }
    }).catch(() => {});
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return enabled;
}

function ScreenTransition({ children }: Readonly<{ children: React.ReactNode }>) {
  const motion = useContext(MotionContext);
  const progress = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!motion) {
      progress.setValue(1);
      return;
    }
    progress.setValue(0);
    const transition = Animated.timing(progress, {
      toValue: 1, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    });
    transition.start();
    return () => transition.stop();
  }, [motion, progress]);
  return <Animated.View style={{ gap: 16, opacity: progress, transform: [
    { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
  ] }}>{children}</Animated.View>;
}

function ConnectionBadge({ online, queued }: Readonly<{ online: boolean; queued: number }>) {
  const motion = useContext(MotionContext);
  const opacity = useRef(new Animated.Value(1)).current;
  const pending = queued > 0;
  useEffect(() => {
    opacity.setValue(1);
    if (!pending || !motion) {
      return;
    }
    const pulse = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.83, duration: 850, useNativeDriver: true, isInteraction: false }),
      Animated.timing(opacity, { toValue: 1, duration: 850, useNativeDriver: true, isInteraction: false }),
    ]));
    pulse.start();
    return () => pulse.stop();
  }, [motion, opacity, pending]);
  return (
    <Animated.Text accessibilityLiveRegion="polite" style={[s.connection, !online && s.offline, { opacity }]}>
      {online ? 'En línea' : 'Sin conexión'}{pending ? ' · ' + queued + ' pendientes' : ''}
    </Animated.Text>
  );
}

function Row({ label, detail, selected, image, onPress }: Readonly<{
  label: string; detail?: string; selected?: boolean; image?: BikeImage; onPress: () => void;
}>) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
      android_ripple={{ color: '#E9DCC1' }}
      style={({ pressed }) => [s.row, selected && s.selectedRow, pressed && s.pressed]}>
      {image && <Image source={bikeImages[image]} style={s.bikeThumbnail} accessible={false} />}
      <View style={s.rowCopy}>
        <Text style={s.label}>{label}</Text>
        {detail && <Text style={s.muted}>{detail}</Text>}
      </View>
      <Text accessible={false} style={s.arrow}>{selected ? '✓' : '›'}</Text>
    </Pressable>
  );
}

type ButtonProps = Readonly<{ icon?: MotoIconName; label: string; onPress: () => void; prominent?: boolean; disabled?: boolean }>;
function Button({ label, icon, onPress, prominent = false, disabled = false }: ButtonProps) {
  const motion = useContext(MotionContext);
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!motion || disabled) {
      scale.stopAnimation();
      scale.setValue(1);
    }
    return () => scale.stopAnimation();
  }, [disabled, motion, scale]);

  function animate(toValue: number) {
    if (motion) {
      Animated.timing(scale, { toValue, duration: 110, useNativeDriver: true }).start();
    }
  }

  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        onPressIn={() => animate(0.97)}
        onPressOut={() => animate(1)}
        style={({ pressed }) => [s.button, prominent && s.primary, pressed && s.pressed, disabled && s.disabled]}
      >
        <View style={s.iconLabel}>
          {icon && <Image source={motoIcons[icon]} style={s.motoIcon} accessible={false} />}
          <Text style={s.buttonText}>{label}</Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}

type InputProps = Readonly<{
  label: string;
  value: string;
  onChange: (v: string) => void;
  secret?: boolean;
  numeric?: boolean;
  error?: string;
}>;
function Input({ label, value, onChange, secret = false, numeric = false, error }: InputProps) {
  return (
    <View>
      <Text style={s.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={[s.input, error && s.invalid]}
        value={value}
        onChangeText={onChange}
        autoCapitalize="none"
        secureTextEntry={secret}
        keyboardType={numeric ? 'number-pad' : 'default'}
        placeholderTextColor="#475569"
      />
      {error && <Text style={s.error}>{error}</Text>}
    </View>
  );
}

function buildLocalAuthRequest(mode: Exclude<Mode, 'oidc'>, auth: Record<string, string>) {
  const { email, password, totp, token } = auth;
  if (mode === 'login') {
    return { route: 'login', payload: { email, password, ...(totp ? { totp } : {}), client: 'mobile' } };
  }
  if (mode === 'register') {
    return { route: 'register', payload: { email, password } };
  }
  if (mode === 'recover') {
    return { route: 'password-reset/request', payload: { email } };
  }
  return { route: 'password-reset/confirm', payload: { token, password } };
}

async function completeOidcExchange(
  api: Api,
  base: string,
  grant: OidcGrant | undefined,
  totp: string | undefined,
): Promise<NativeSession> {
  const saved = JSON.parse((await SecureStore.getItemAsync('motosys.oidc')) ?? 'null');
  if (!saved || saved.base !== base || saved.expires < Date.now() || !grant) {
    throw new Error('Vuelve a iniciar el acceso federado.');
  }
  if (grant.requiresMfa && !/^\d{6}$/.test(totp ?? '')) {
    throw new Error('Escribe los seis dígitos TOTP.');
  }
  const value = await api<Session>('/api/core/auth/oidc/mobile/exchange', 'POST', {
    ticket: grant.ticket,
    verifier: saved.verifier,
    ...(totp ? { code: totp } : {}),
  });
  if (!value.accessToken) {
    throw new Error('No se recibió sesión móvil.');
  }
  const next: NativeSession = { account: value.account, token: value.accessToken };
  await SecureStore.setItemAsync('motosys.session', JSON.stringify({ ...next, base }));
  await SecureStore.deleteItemAsync('motosys.oidc');
  return next;
}

export default function App() {
  const motion = useMotionPreference();
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <MotionContext.Provider value={motion}>
        <MobileApp />
      </MotionContext.Provider>
    </SafeAreaProvider>
  );
}

function MobileApp() {
  const insets = useSafeAreaInsets();
  const [fonts, fontError] = useFonts({ Inter_400Regular, Inter_700Bold });
  const [base, setBase] = useState('');
  const [originText, setOriginText] = useState('');
  const [session, setSession] = useState<NativeSession>();
  const [mode, setMode] = useState<Mode>('login');
  const [grant, setGrant] = useState<OidcGrant>();
  const [auth, setAuth] = useState<Record<string, string>>({});
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(true);
  const [screen, setScreen] = useState('vehicles');
  const [choice, setChoice] = useState('');
  const [garageView, setGarageView] = useState<GarageView>('home');
  const [managedId, setManagedId] = useState('');
  const [showServer, setShowServer] = useState(false);
  const [showTotp, setShowTotp] = useState(false);
  const [bikes, setBikes] = useState<Bike[]>([]);
  const [loadedGarageKey, setLoadedGarageKey] = useState('');
  const [bike, setBike] = useState('');
  const [catalog, setCatalog] = useState<CatalogModel[]>([]);
  const [workshops, setWorkshops] = useState<Workshop[]>([]);
  const [workshop, setWorkshop] = useState('');
  const [shortcut, setShortcut] = useState('');
  const [insights, setInsights] = useState<BikeInsights>();
  const [insightRevision, setInsightRevision] = useState(0);
  const [pending, setPending] = useState<Pending[]>([]);
  const [editing, setEditing] = useState<Pending>();
  const [result, setResult] = useState<unknown>();
  const lock = useRef(false);
  const serial = useRef(Promise.resolve());

  function enqueue(job: () => Promise<void>) {
    const next = serial.current.then(job);
    serial.current = next.catch(() => {});
    return next;
  }

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(prefs)
      .then(async saved => {
        if (!saved || !alive) {
          return;
        }
        const origin = serverOrigin(saved);
        setBase(origin);
        setOriginText(origin);
        const stored = await SecureStore.getItemAsync('motosys.session');
        if (stored && alive) {
          const value = JSON.parse(stored) as NativeSession & { base: string };
          if (value.base !== origin) {
            return;
          }
          try {
            const current = await createApi(origin, value.token)<Session>('/api/core/auth/session');
            setSession({ token: value.token, account: current.account });
          } catch (error) {
            if (!(error instanceof ApiError)) {
              setSession(value);
            }
          }
        }
      })
      .catch(() => setStatus('No se pudo recuperar la configuración.'));
    const unsubscribe = NetInfo.addEventListener(net => setOnline(net.isConnected !== false));
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    function receive(url: string) {
      try {
        const link = new URL(url);
        const ticket = link.searchParams.get('ticket') ?? '';
        if (link.protocol === 'motosys:' && link.hostname === 'oidc' && /^[A-Za-z0-9_-]{43}$/.test(ticket)) {
          setGrant({ ticket, requiresMfa: link.searchParams.get('mfa') === '1' });
          setMode('oidc');
        }
      } catch {
        // Ignore malformed deep links.
      }
    }
    void Linking.getInitialURL().then(url => {
      if (url) {
        receive(url);
      }
    });
    const listener = Linking.addEventListener('url', event => receive(event.url));
    return () => listener.remove();
  }, []);

  const queueKey = session ? 'motosys.events.' + encodeURIComponent(base) + '.' + session.account.id : '';
  const api = createApi(base, session?.token);

  async function refreshBikes() {
    const rows = await api<Bike[]>('/api/core/motorcycles');
    setBikes(rows);
    setLoadedGarageKey(queueKey);
    setBike(previous => (rows.some(x => x.id === previous) ? previous : rows[0]?.id ?? ''));
    if (queueKey) {
      await AsyncStorage.setItem(queueKey + '.vehicles', JSON.stringify(rows));
    }
  }

  useEffect(() => {
    if (!queueKey) {
      return;
    }
    let alive = true;
    enqueue(async () => {
      const saved = JSON.parse((await AsyncStorage.getItem(queueKey)) ?? '[]') as Pending[];
      if (alive) {
        setPending(saved);
      }
      if (online) {
        await replay(saved, api, async rows => {
          await AsyncStorage.setItem(queueKey, JSON.stringify(rows));
          if (alive) {
            setPending(rows);
          }
        });
        if (alive && saved.length) {
          setInsightRevision(previous => previous + 1);
        }
      }
    }).catch(() => {
      if (alive) {
        setStatus('No se pudo sincronizar la cola.');
      }
    });
    if (online) {
      void refreshBikes().catch(error => {
        if (alive) {
          setStatus((error as Error).message);
        }
      });
    } else {
      AsyncStorage.getItem(queueKey + '.vehicles').then(raw => {
        if (alive && raw) {
          const rows = JSON.parse(raw) as Bike[];
          setBikes(rows);
          setBike(previous => rows.some(item => item.id === previous) ? previous : rows[0]?.id ?? '');
        }
      });
    }
    return () => {
      alive = false;
    };
  }, [queueKey, online]);

  useEffect(() => {
    if (!(session && online)) {
      setCatalog([]);
      return;
    }
    let current = true;
    void api<CatalogModel[]>('/api/analytics/catalog')
      .then(rows => { if (current) { setCatalog(rows); } })
      .catch(() => {});
    return () => { current = false; };
  }, [session, online]);

  async function refreshWorkshops(preferred?: string) {
    const rows = await api<Workshop[]>('/api/core/workshops');
    setWorkshops(rows);
    setWorkshop(current => preferred || (rows.some(row => row.id === current) ? current : rows[0]?.id ?? ''));
  }

  useEffect(() => {
    if (session && online && session.account.role !== 'RIDER') {
      void refreshWorkshops(session.account.workshopId).catch((error: Error) => setStatus(error.message));
    }
  }, [session, online]);

  useEffect(() => {
    setInsights(undefined);
    if (!session || !online || !bike) {
      return;
    }
    let current = true;
    void loadBikeInsights(api, bike).then(value => { if (current) setInsights(value); });
    return () => { current = false; };
  }, [session, online, bike, insightRevision]);

  async function guarded(fn: () => Promise<void>) {
    if (lock.current) {
      return;
    }
    lock.current = true;
    setBusy(true);
    setStatus('');
    try {
      await fn();
    } catch (error) {
      setStatus((error as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function saveOrigin() {
    await guarded(async () => {
      const next = serverOrigin(originText);
      await AsyncStorage.setItem(prefs, next);
      setBase(next);
      setStatus('Servidor guardado.');
    });
  }

  async function startFederated(provider: string) {
    await guarded(async () => {
      if (!base) {
        throw new Error('Guarda primero la URL HTTPS.');
      }
      const bytes = await Crypto.getRandomBytesAsync(32);
      const verifier = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
      const challenge = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier);
      await SecureStore.setItemAsync('motosys.oidc', JSON.stringify({ base, verifier, expires: Date.now() + 300000 }));
      await Linking.openURL(base + '/api/core/auth/oidc/' + provider + '/start?challenge=' + challenge);
    });
  }

  async function authenticateLocal(localMode: Exclude<Mode, 'oidc'>) {
    if (localMode !== 'reset' && !auth.email?.trim()) {
      throw new Error('Escribe el correo electrónico.');
    }
    if (localMode !== 'recover' && !auth.password) {
      throw new Error('Escribe la contraseña.');
    }
    if (!base) {
      throw new Error('Guarda primero la URL HTTPS.');
    }
    const { route, payload } = buildLocalAuthRequest(localMode, auth);
    const value = await api<Session>('/api/core/auth/' + route, 'POST', payload);
    if (localMode === 'login' && value.accessToken) {
      const next = { account: value.account, token: value.accessToken };
      await SecureStore.setItemAsync('motosys.session', JSON.stringify({ ...next, base }));
      setSession(next);
    } else if (localMode === 'recover') {
      setStatus('Si la cuenta es elegible, recibirá un enlace.');
    } else {
      setMode('login');
      setStatus('Cuenta actualizada. Inicia sesión.');
    }
    setAuth({});
  }

  async function authenticate() {
    await guarded(async () => {
      if (mode === 'oidc') {
        const next = await completeOidcExchange(api, base, grant, auth.totp);
        setGrant(undefined);
        setAuth({});
        setSession(next);
        return;
      }
      await authenticateLocal(mode);
    });
  }

  async function handleLogout() {
    await guarded(async () => {
      try {
        if (online) {
          await api('/api/core/auth/logout', 'POST');
        }
      } catch {
        // The queue is stored separately and remains available after signing in again.
      }
      await SecureStore.deleteItemAsync('motosys.session');
      setSession(undefined);
      setBikes([]);
      setLoadedGarageKey('');
      setBike('');
      setWorkshops([]);
      setWorkshop('');
      setPending([]);
      setResult(undefined);
      setMode('login');
      navigate('vehicles');
    });
  }

  function navigate(next: string, action = '', preset = '', view: GarageView = 'home') {
    setGarageView(view);
    setEditing(undefined);
    setShortcut(preset);
    setScreen(next);
    setChoice(action);
    setResult(undefined);
    setStatus('');
  }

  function openFleet() {
    setManagedId('');
    navigate('vehicles', '', '', 'fleet');
  }

  function openManagedMotorcycle(id: string) {
    setManagedId(id);
    navigate('vehicles', '', '', 'motorcycle');
  }

  function goBack() {
    if (editing) {
      navigate('account');
    } else if (shortcut === 'expense') {
      navigate('vehicles', 'history');
    } else if (garageView === 'motorcycle' && choice) {
      openManagedMotorcycle(managedId);
    } else if (garageView === 'motorcycle') {
      openFleet();
    } else if (garageView === 'fleet' && choice) {
      openFleet();
    } else {
      navigate(choice ? screen : 'vehicles');
    }
  }

  function discardPending(entry: Pending) {
    Alert.alert('Descartar registro', 'Se eliminará de esta cola local.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Descartar', style: 'destructive', onPress: () => void guarded(() => enqueue(async () => {
        const saved = JSON.parse((await AsyncStorage.getItem(queueKey)) ?? '[]') as Pending[];
        const next = saved.filter(item => item.key !== entry.key);
        await AsyncStorage.setItem(queueKey, JSON.stringify(next));
        setPending(next);
      })) },
    ]);
  }

  function editPending(entry: Pending) {
    const motorcycle = bikes.find(item => entry.path === '/api/core/motorcycles/' + item.id + '/events');
    if (!motorcycle) {
      setStatus('La motocicleta ya no está disponible para corregir este registro.');
      return;
    }
    navigate('vehicles', 'partType' in entry.body ? 'part' : 'event');
    setBike(motorcycle.id);
    setEditing(entry);
  }

  useEffect(() => {
    if (!session || (!choice && screen === 'vehicles' && garageView === 'home')) {
      return;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (lock.current) {
        return true;
      }
      goBack();
      return true;
    });
    return () => subscription.remove();
  }, [session, choice, screen, garageView, managedId, editing, shortcut]);

  if (!fonts && !fontError) {
    return <View style={s.shell}><Text accessibilityLiveRegion="polite">Cargando MotoSys…</Text></View>;
  }

  if (!session) {
    return (
      <KeyboardAvoidingView style={[s.app, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.shell, { paddingBottom: 24 + insets.bottom }]} keyboardShouldPersistTaps="handled">
          <View style={s.logoLine}>
            <Image source={require('./assets/motosys.png')} style={s.logo} />
            <Text style={s.brand}>MotoSys</Text>
          </View>
          <Text accessibilityRole="header" style={s.title}>{access[mode]}</Text>
          {(!base || showServer) && (
            <View style={s.card}>
              <Input label="Servidor HTTPS" value={originText} onChange={setOriginText} />
              <Button label="Guardar servidor" onPress={() => void saveOrigin()} disabled={busy} />
            </View>
          )}
          {mode !== 'reset' && mode !== 'oidc' && (
            <Input label="Correo electrónico" value={auth.email ?? ''} onChange={email => setAuth({ ...auth, email })} />
          )}
          {mode === 'reset' && (
            <Input label="Token del enlace de recuperación" value={auth.token ?? ''} onChange={token => setAuth({ ...auth, token })} />
          )}
          {mode !== 'recover' && mode !== 'oidc' && (
            <Input label="Contraseña" value={auth.password ?? ''} onChange={password => setAuth({ ...auth, password })} secret />
          )}
          {mode === 'login' && !showTotp && <Row label="Usar código de verificación" onPress={() => setShowTotp(true)} />}
          {((mode === 'login' && showTotp) || (mode === 'oidc' && grant?.requiresMfa)) && (
            <Input label="Código TOTP" value={auth.totp ?? ''} onChange={totp => setAuth({ ...auth, totp })} numeric />
          )}
          <Button label={busy ? 'Procesando…' : access[mode]} prominent disabled={busy} onPress={() => void authenticate()} />
          {mode === 'login' && (
            <View style={s.wrap}>
              {['Google', 'Microsoft', 'Dev'].map(provider => (
                <Button key={provider} label={provider} disabled={busy} onPress={() => void startFederated(provider.toLowerCase())} />
              ))}
            </View>
          )}
          {(['login', 'register', 'recover', 'reset'] as Mode[])
            .filter(item => item !== mode)
            .map(item => (
              <Row key={item} label={access[item]} onPress={() => { setMode(item); setStatus(''); }} />
            ))}
          {base && <Row label={showServer ? 'Ocultar servidor' : 'Configurar servidor'} onPress={() => setShowServer(!showServer)} />}
          {!!status && <Text accessibilityLiveRegion="polite" style={s.feedback}>{status}</Text>}
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  const panels = accountPanels(session.account);
  const panel = panels.find(item => item.id === screen) ?? panels[0];
  const garageLoaded = Boolean(queueKey) && loadedGarageKey === queueKey;
  const emptyGarage = garageLoaded && bikes.length === 0;
  const canRegisterBike = panels.find(item => item.id === 'vehicles')?.actions.some(item => item.id === 'create');
  const actions = panel.actions.filter(item => !emptyGarage || !item.fields?.some(field => field.name === 'motorcycleId'));
  const action = actions.find(item => item.id === choice);
  const activeShortcut = dailyShortcuts.find(item => item.id === shortcut);
  const activeBike = bikes.find(item => item.id === bike);
  const managedBike = bikes.find(item => item.id === managedId);
  const operationBike = garageView === 'motorcycle' ? managedBike?.id ?? '' : bike;
  const editDefaults: Record<string, string> = action?.id === 'edit' && managedBike
    ? { plate: managedBike.plate, make: managedBike.make, model: managedBike.model,
      modelYear: managedBike.model_year?.toString() ?? '' }
    : {};
  const needsBike = action?.fields?.some(field => field.name === 'motorcycleId');
  const showWorkshop = panel.id === 'workshop' || panel.id === 'admin';

  return (
    <KeyboardAvoidingView style={[s.app, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusBar barStyle="dark-content" />
      <View style={s.header}>
        <View style={s.logoLine}>
          <Image source={require('./assets/motosys.png')} style={s.mark} />
          <Text style={s.brand}>MotoSys</Text>
        </View>
        <ConnectionBadge online={online} queued={pending.length} />
      </View>
      <ScrollView key={[screen, choice, shortcut, garageView, managedId].join(':')} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <ScreenTransition>
          {screen === 'account' && (
            <AccountScreen role={roles[session.account.role]} pending={pending} online={online} base={base}
              busy={busy} onEdit={editPending} onDiscard={discardPending} onLogout={() => void handleLogout()} />
          )}
          {screen !== 'account' && action && (
            <>
              <Row label="Volver" onPress={() => { if (!lock.current) { goBack(); } }} />
              <Text style={s.title} accessibilityRole="header">{activeShortcut?.label ?? action.label}</Text>
              {action.id === 'history' && <Button icon="fuel" label="Registrar otro gasto"
                disabled={busy} onPress={() => navigate('vehicles', 'event', 'expense')} />}
              {needsBike && !editing && garageView === 'home' && bikes.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
                  {bikes.map(item => <Row key={item.id} label={item.plate} selected={bike === item.id}
                    onPress={() => { if (!lock.current) { setBike(item.id); setResult(undefined); setStatus(''); } }} />)}
                </ScrollView>
              )}
              {showWorkshop && workshops.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
                  {workshops.map(item => <Row key={item.id} label={item.name} selected={workshop === item.id}
                    onPress={() => { if (!lock.current) { setWorkshop(item.id); setResult(undefined); } }} />)}
                </ScrollView>
              )}
              <View style={s.card}>
                <Operation
                  key={[action.id, operationBike, workshop, shortcut, editing?.key].join(':')}
                  action={action}
                  catalog={catalog}
                  motorcycle={bikes.find(item => item.id === operationBike)}
                  loadProfile={action.id === 'shop-profile-save' ? id => workshopProfileDefaults(api, id) : undefined}
                  defaults={{ motorcycleId: operationBike, workshopId: workshop, occurredAt: colombianDate(), partPosition: 'General', ...editDefaults, ...activeShortcut?.values, ...pendingDefaults(editing) }}
                  busy={busy}
                  onRun={(path, body) => guarded(async () => {
                    if (action.event && body) {
                      const entry = { key: Crypto.randomUUID(), path, body };
                      await enqueue(async () => {
                        const saved = JSON.parse((await AsyncStorage.getItem(queueKey)) ?? '[]') as Pending[];
                        const next = [...saved.filter(item => item.key !== editing?.key), entry];
                        await AsyncStorage.setItem(queueKey, JSON.stringify(next));
                        setPending(next);
                        const remaining = online
                          ? await replay(next, api, async rows => {
                            await AsyncStorage.setItem(queueKey, JSON.stringify(rows));
                            setPending(rows);
                          })
                          : next;
                        setInsightRevision(previous => previous + 1);
                        if (editing) {
                          navigate('account');
                        }
                        setStatus(remaining.some(item => item.key === entry.key) ? 'Registro pendiente de sincronización.' : 'Registro sincronizado.');
                      });
                      return;
                    }
                    if (!online) {
                      throw new Error('Esta operación requiere conexión.');
                    }
                    if (action.binary) {
                      const file = await FileSystem.downloadAsync(base + path, (FileSystem.cacheDirectory ?? '') + action.binary, {
                        headers: { Authorization: 'Bearer ' + session.token },
                      });
                      if (file.status !== 200) {
                        throw new Error('No se pudo descargar el archivo (' + file.status + ').');
                      }
                      await Sharing.shareAsync(file.uri);
                    } else {
                      setResult(await api(path, action.method, body));
                    }
                    if (action.id === 'shop-add') {
                      await refreshWorkshops();
                    }
                    if (['create', 'edit', 'delete', 'odo'].includes(action.id)) {
                      await refreshBikes();
                    }
                    if (emptyGarage && action.id === 'create') {
                      navigate('vehicles');
                    } else if (garageView !== 'home' && (action.id === 'create' || action.id === 'delete')) {
                      openFleet();
                    }
                    if (garageView === 'motorcycle' && action.id === 'edit') {
                      openManagedMotorcycle(managedId);
                    }
                    setStatus('Operación completada.');
                  })}
                />
              </View>
              {result !== undefined && <ScreenTransition>
                <Result value={result} motorcycle={bike} busy={busy} onDownload={(path, name) => void guarded(async () => {
                  if (!online) { throw new Error('La descarga requiere conexión.'); }
                  const file = await FileSystem.downloadAsync(base + path, (FileSystem.cacheDirectory ?? '') + encodeURIComponent(name), {
                    headers: { Authorization: 'Bearer ' + session.token },
                  });
                  if (file.status !== 200) { throw new Error('No se pudo descargar el archivo.'); }
                  await Sharing.shareAsync(file.uri);
                  setStatus('Archivo descargado.');
                })} />
              </ScreenTransition>}
            </>
          )}
          {screen === 'vehicles' && !action && garageView === 'home' && (
            <>
              <Text style={s.title} accessibilityRole="header">Mi garaje</Text>
              {emptyGarage && canRegisterBike ? (
                <View style={s.card}>
                  <Text style={s.subtitle} accessibilityRole="header">Agrega tu primera moto</Text>
                  <Text style={s.muted}>Registra tu moto para llevar su kilometraje, gastos y mantenimientos en un mismo lugar.</Text>
                  {!online && <Text style={s.muted}>Conéctate a internet para registrarla.</Text>}
                  <Button prominent label="Registrar mi primera moto" disabled={!online || busy}
                    onPress={() => navigate('vehicles', 'create')} />
                </View>
              ) : <GarageSummary bike={activeBike}
                segment={findCatalogModel(catalog, activeBike)?.segment}
                insights={insights} online={online}
                onFuel={() => navigate('vehicles', 'event', 'fuel')} />}
              {activeBike && (
                <View style={s.actionList}>
                  <Button icon="oil" label="Registrar mantenimiento" onPress={() => navigate('vehicles', 'event', 'maintenance')} />
                  <Row label="Registrar cambio de pieza" onPress={() => navigate('vehicles', 'part')} />
                  <Button icon="distance" label="Actualizar km" onPress={() => navigate('vehicles', 'odo', 'distance')} />
                  <Row label="Consultar historial" onPress={() => navigate('vehicles', 'history')} />
                </View>
              )}
              {!(emptyGarage && canRegisterBike) && <Row label="Gestionar mis motos" detail={bikes.length + (bikes.length === 1 ? ' motocicleta' : ' motocicletas')}
                onPress={openFleet} />}
            </>
          )}
          {screen === 'vehicles' && !action && garageView !== 'home' && (
            <FleetScreen bikes={bikes} activeId={bike} motorcycle={managedBike} detail={garageView === 'motorcycle'}
              actionIds={panel.actions.map(item => item.id)} onBack={goBack} onSelect={openManagedMotorcycle}
              onActivate={id => { setBike(id); setStatus('Motocicleta activa actualizada.'); }}
              onAction={id => navigate('vehicles', id, '', id === 'create' ? 'fleet' : 'motorcycle')} />
          )}
          {screen === 'directory' && (
            <>
              <Text style={s.title} accessibilityRole="header">Buscar talleres</Text>
              <WorkshopDirectory key={bike} api={api} motorcycle={activeBike} online={online} />
            </>
          )}
          {screen !== 'account' && screen !== 'vehicles' && screen !== 'directory' && !action && (
            <>
              <Text style={s.title} accessibilityRole="header">{panel.label}</Text>
              {panel.id === 'analytics' && <ExpensePanel base={base} token={session.token} online={online} revision={insightRevision} />}
              <View style={s.actionList}>
                {actions.map(item => <Row key={item.id} label={item.label} onPress={() => navigate(panel.id, item.id)} />)}
              </View>
            </>
          )}
          {!!status && <Text style={s.feedback} accessibilityLiveRegion="polite">{status}</Text>}
        </ScreenTransition>
      </ScrollView>
      <View style={[s.tabBar, { paddingBottom: 8 + insets.bottom }]} accessibilityRole="tablist">
        {[...panels.map(item => item.id), 'account'].map(id => (
          <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: screen === id, disabled: busy }}
            disabled={busy} onPress={() => navigate(id)} style={({ pressed }) => [s.tab, pressed && s.pressed]}>
            <View style={[s.tabIcon, screen === id && s.activeTab]}>
              <Image source={motoIcons[panelIcon(id)]} style={s.motoIcon} accessible={false} />
            </View>
            <Text style={[s.tabLabel, screen === id && s.activeTabLabel]}>{sections[id].label}</Text>
          </Pressable>
        ))}
      </View>
    </KeyboardAvoidingView>
  );
}

function FleetScreen({ bikes, activeId, motorcycle, detail, actionIds, onBack, onSelect, onActivate, onAction }: Readonly<{
  bikes: Bike[]; activeId: string; motorcycle?: Bike; detail: boolean; actionIds: string[];
  onBack: () => void; onSelect: (id: string) => void; onActivate: (id: string) => void; onAction: (id: string) => void;
}>) {
  if (detail && motorcycle) {
    const active = motorcycle.id === activeId;
    return (
      <>
        <Row label="Volver a mis motos" onPress={onBack} />
        <Text style={s.title} accessibilityRole="header">{motorcycle.plate}</Text>
        <View style={s.card}>
          <Text style={s.subtitle}>{motorcycle.make} {motorcycle.model}</Text>
          {active && <Text style={s.muted}>Motocicleta activa</Text>}
          {!active && <Button prominent label="Usar como moto activa" onPress={() => onActivate(motorcycle.id)} />}
          {actionIds.includes('edit') && <Row label="Editar datos" onPress={() => onAction('edit')} />}
        </View>
        {actionIds.includes('delete') && <Row label="Eliminar moto" onPress={() => onAction('delete')} />}
      </>
    );
  }
  return (
    <>
      <Row label="Volver al garaje" onPress={onBack} />
      <Text style={s.title} accessibilityRole="header">Gestionar mis motos</Text>
      <View style={s.actionList}>
        {bikes.map(item => <Row key={item.id} label={item.plate} selected={item.id === activeId}
          detail={item.make + ' ' + item.model} onPress={() => onSelect(item.id)} />)}
        {!bikes.length && <Text style={s.muted}>Todavía no hay motos registradas.</Text>}
      </View>
      {actionIds.includes('create') && <Button prominent label={bikes.length ? 'Registrar otra moto' : 'Registrar motocicleta'} onPress={() => onAction('create')} />}
    </>
  );
}

function AccountScreen({ role, pending, online, base, busy, onEdit, onDiscard, onLogout }: Readonly<{
  role: string; pending: Pending[]; online: boolean; base: string; busy: boolean;
  onEdit: (entry: Pending) => void; onDiscard: (entry: Pending) => void; onLogout: () => void;
}>) {
  const rejected = pending.filter(row => row.issue);
  return (
    <>
      <Text style={s.title} accessibilityRole="header">Mi cuenta</Text>
      <View style={s.card}>
        <Text style={s.subtitle} accessibilityRole="header">Mi sesión</Text>
        <Text style={s.label}>{role}</Text>
      </View>
      <View style={s.card}>
        <Text style={s.subtitle} accessibilityRole="header">Sincronización</Text>
        <Text style={s.muted}>{pending.length ? pending.length + ' registros en la cola' : 'Sin registros pendientes'}</Text>
        {rejected.map(row => (
          <View key={row.key} style={s.form}>
            <Text style={s.error}>{row.issue} · Registro retenido</Text>
            <View style={s.wrap}>
              <Button label="Corregir" disabled={busy} onPress={() => onEdit(row)} />
              <Button label="Descartar" disabled={busy} onPress={() => onDiscard(row)} />
            </View>
          </View>
        ))}
      </View>
      <AccountConnection base={base} online={online} />
      <Button label="Cerrar sesión" disabled={busy} onPress={onLogout} />
    </>
  );
}

async function checkServerHealth(base: string, signal: AbortSignal) {
  const url = new URL('/health', serverOrigin(base));
  return (await fetch(url.href, { signal, cache: 'no-store', redirect: 'error' })).ok;
}

function AccountConnection({ base, online }: Readonly<{ base: string; online: boolean }>) {
  const [state, setState] = useState('Consultando servidor…');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!online) {
      setState('Teléfono sin conexión');
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    let current = true;
    setState('Consultando servidor…');
    void checkServerHealth(base, controller.signal)
      .then(available => {
        if (current) { setState(available ? 'Servidor disponible' : 'Servidor no disponible'); }
      })
      .catch(() => {
        if (current) { setState('Servidor no disponible'); }
      })
      .finally(() => clearTimeout(timer));
    return () => { current = false; clearTimeout(timer); controller.abort(); };
  }, [base, online, attempt]);
  return (
    <View style={s.card}>
      <Text style={s.subtitle} accessibilityRole="header">Conexión</Text>
      <Text style={s.label} accessibilityLiveRegion="polite">{state}</Text>
      <Button label="Comprobar conexión" disabled={!online || state === 'Consultando servidor…'}
        onPress={() => retry(value => value + 1)} />
    </View>
  );
}

function GarageSummary({ bike, segment, insights, online, onFuel }: Readonly<{
  bike?: Bike; segment?: string; insights?: BikeInsights; online: boolean; onFuel: () => void;
}>) {
  const settled = Boolean(insights) || !online;
  const prediction = insights?.recommendation;
  const source = recommendationSource(prediction);
  return (
    <View style={s.garage}>
      <Text style={s.garageCaption}>MI MOTO</Text>
      <Text style={s.garagePlate}>{bike?.plate ?? 'Sin motocicletas'}</Text>
      {bike && (
        <>
          <Text style={s.garageCaption}>{bike.make} {bike.model}</Text>
          <View style={s.garageMetrics}>
            <Text style={s.garageCaption}>Odómetro actual</Text>
            <Text style={s.garageValue}>{bike.odometer_km == null ? 'No disponible' : distance(bike.odometer_km)}</Text>
            <Button label="Registrar tanqueo" icon="fuel" prominent onPress={onFuel} />
            <BikePortrait image={bikeImage(bike.make, bike.model, segment)} />
            <Text style={s.garageCaption}>Gasto acumulado</Text>
            <Text style={s.garageValue}>{insights?.tco ? pesos(insights.tco.tco_cop) : availability(settled)}</Text>
            <Text style={s.garageCaption}>Próximo mantenimiento estimado</Text>
            <Text style={s.garageValue}>{prediction
              ? readableDate(prediction.next_maintenance_date) + ' · ' + pesos(prediction.expected_cost_cop)
              : predictionStatus(settled)}</Text>
            {!!source && <Text style={s.garageCaption}>{source}</Text>}
          </View>
        </>
      )}
    </View>
  );
}

function PhotoCredit({ image, light = false }: Readonly<{ image: BikeImage; light?: boolean }>) {
  const credit = bikeCredit(image);
  if (!credit) { return null; }
  const style = light ? s.photoCreditLight : s.photoCredit;
  function open(url: string) {
    void Linking.openURL(url).catch(() => Alert.alert('No se pudo abrir el enlace.'));
  }
  return <View style={s.creditLine}>
    <Text accessibilityRole="link" style={style} onPress={() => open(credit.source)}>{credit.author}</Text>
    <Text accessibilityRole="link" style={style} onPress={() => open(licenseUrl(credit.version))}>CC BY-SA {credit.version}</Text>
  </View>;
}

function BikePortrait({ image }: Readonly<{ image: BikeImage }>) {
  return (
    <View style={s.bikePortrait}>
      <View style={s.bikePhotoFrame}>
        <Image source={bikeImages[image]} style={s.bikePhoto} resizeMode="contain" accessible={false} />
      </View>
      {bikeCredit(image) ? <PhotoCredit image={image} light /> : <Text style={s.garageCaption}>Silueta de referencia</Text>}
    </View>
  );
}

function pendingDefaults(entry?: Pending) {
  if (!entry) { return {}; }
  return Object.fromEntries(Object.entries(entry.body).map(([name, value]) => [
    name, name === 'occurredAt' || name === 'reviewDueAt' ? String(value).slice(0, 10) : String(value),
  ]));
}

function DocumentButton({ path, name, busy, onDownload }: Readonly<{
  path: string; name: string; busy: boolean; onDownload: (path: string, name: string) => void;
}>) {
  if (!path) { return null; }
  return <Button label="Descargar" icon="download" disabled={busy} onPress={() => onDownload(path, name)} />;
}

function ExpensePanel({ base, token, online, revision }: Readonly<{
  base: string; token: string; online: boolean; revision: number;
}>) {
  const [month, setMonth] = useState(() => colombianDate().slice(0, 7));
  const [rows, setRows] = useState<Awaited<ReturnType<typeof monthlyExpenses>>>();
  const [attempt, retry] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
    setRows(undefined);
    setError(false);
    if (!online) { return; }
    let active = true;
    void monthlyExpenses(createApi(base, token), month).then(value => {
      if (active) { setRows(value); }
    }).catch(() => {
      if (active) { setError(true); }
    });
    return () => { active = false; };
  }, [base, token, online, revision, month, attempt]);
  const total = rows?.reduce((sum, row) => sum + row.amount, 0) ?? 0;
  return (
    <View style={s.expensePanel}>
      <View style={s.expenseHero}>
        <Text style={s.expenseCaption} accessibilityRole="header">Gastos del mes</Text>
        <Text style={s.expenseTotal}>{rows ? pesos(total) : '—'}</Text>
        <View style={s.expenseMonth}>
          <Pressable accessibilityRole="button" accessibilityLabel="Mes anterior"
            onPress={() => setMonth(value => shiftMonth(value, -1))}
            style={({ pressed }) => [s.expenseArrow, pressed && s.pressed]}>
            <Text style={s.expenseArrowText}>‹</Text>
          </Pressable>
          <Text style={s.expensePeriod}>{monthTitle(month)}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Mes siguiente"
            accessibilityState={{ disabled: month >= colombianDate().slice(0, 7) }}
            disabled={month >= colombianDate().slice(0, 7)}
            onPress={() => setMonth(value => shiftMonth(value, 1))}
            style={({ pressed }) => [s.expenseArrow, pressed && s.pressed, month >= colombianDate().slice(0, 7) && s.disabled]}>
            <Text style={s.expenseArrowText}>›</Text>
          </Pressable>
        </View>
      </View>
      <View style={s.expenseBody}>
        {!online && <Text style={s.muted}>Conéctate para consultar gastos.</Text>}
        {error && <View style={s.form}>
          <Text accessibilityLiveRegion="polite" style={s.error}>No se pudieron cargar los gastos.</Text>
          <Button label="Reintentar" onPress={() => retry(value => value + 1)} />
        </View>}
        {online && !rows && !error && <Text accessibilityLiveRegion="polite" style={s.muted}>Consultando gastos…</Text>}
        {rows?.length === 0 && <Text style={s.muted}>Este mes todavía no tiene gastos registrados.</Text>}
        {!!rows?.length && <Text style={s.label} accessibilityRole="header">Por categoría</Text>}
      {rows?.map(row => (
        <View key={row.category}>
          <View style={s.expenseLabels}>
            <Text style={s.expenseCategory}>{row.category}</Text>
            <Text style={s.expenseAmount}>{pesos(row.amount)}</Text>
          </View>
          <View style={s.expenseTrack} accessible={false}>
            <View style={[s.expenseBar, { width: `${100 * row.amount / Math.max(1, rows[0].amount)}%` }]} />
          </View>
        </View>
      ))}
      </View>
    </View>
  );
}

function Result({ value, motorcycle, busy, onDownload }: Readonly<{
  value: unknown; motorcycle: string; busy: boolean; onDownload: (path: string, name: string) => void;
}>) {
  const rows = Array.isArray(value) ? value : [value];
  if (!rows.length || value == null) {
    return <Text style={s.feedback}>Sin registros.</Text>;
  }
  return <View style={s.form}>{rows.map((item, index) => (
    <View key={index} style={s.card}>
      {resultFields(item).map(field => (
        <View key={field.key} style={s.resultField}>
          {!!field.label && <Text style={s.muted}>{field.label}</Text>}
          <Text selectable={!field.badge}
            style={[s.resultValue, field.badge && s.badge, field.badge === 'EXPENSE' && s.expenseBadge]}>{field.value}</Text>
        </View>
      ))}
      <DocumentButton path={documentDownload(motorcycle, item)} name={documentName(item)} busy={busy} onDownload={onDownload} />
    </View>
  ))}</View>;
}

function renderOperationField(
  field: Field,
  value: string,
  error: string | undefined,
  file: Picker.DocumentPickerAsset | undefined,
  onChangeValue: (next: string) => void,
  onPickFile: () => void,
) {
  if (field.options) {
    return (
      <View key={field.name}>
        <Text style={s.label}>{field.label}</Text>
        <View style={s.wrap}>
          {field.optional && <Button label="Sin selección" prominent={!value} onPress={() => onChangeValue('')} />}
          {field.options.map(option => (
            <Button key={option} label={optionLabel(option)} prominent={option === value} onPress={() => onChangeValue(option)} />
          ))}
        </View>
        {error && <Text style={s.error}>{error}</Text>}
      </View>
    );
  }
  if (field.type === 'file') {
    return (
      <View key={field.name}>
        <Button label={file?.name ?? 'Seleccionar archivo'} onPress={onPickFile} />
        {error && <Text style={s.error}>{error}</Text>}
      </View>
    );
  }
  const label = field.type === 'date' ? field.label + ' (AAAA-MM-DD)' : field.label;
  return (
    <Input
      key={field.name}
      label={label}
      value={value}
      onChange={onChangeValue}
      numeric={field.type === 'number'}
      error={error}
    />
  );
}

function CatalogPicker({ label, value, options, preview, onPick }: Readonly<{
  label: string; value: string; options: string[]; preview?: (model: string) => BikeImage; onPick: (value: string) => void;
}>) {
  const motion = useContext(MotionContext);
  const [visible, setVisible] = useState(false);
  return (
    <>
      <Row label={label} detail={value || 'Seleccionar'} onPress={() => setVisible(true)} />
      <Modal visible={visible} animationType={motion ? "slide" : "none"} presentationStyle="pageSheet" onRequestClose={() => setVisible(false)}>
        <View style={s.pickerShell}>
          <Button label="Cerrar" onPress={() => setVisible(false)} />
          <ScrollView contentContainerStyle={s.form}>
            {options.map(option => {
              const image = preview?.(option);
              return <View key={option}>
                <Row label={option} image={image} selected={option === value} onPress={() => {
                  onPick(option);
                  setVisible(false);
                }} />
                {image && <PhotoCredit image={image} />}
              </View>;
            })}
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

type OperationProps = Readonly<{
  motorcycle?: Bike;
  loadProfile?: (id: string) => Promise<Record<string, string>>;
  action: Action;
  catalog: CatalogModel[];
  defaults: Record<string, string>;
  busy: boolean;
  onRun: (path: string, body?: object) => void;
}>;

function resolveAutoPath(action: Action, defaults: Record<string, string>) {
  if (!canAutoRun(action, defaults) || missingContext(action, defaults)) {
    return '';
  }
  const request = prepare(action, operationValues(action, defaults));
  return Object.keys(request.errors).length ? '' : request.path;
}

function idleOperationLabel(autoRunnable: boolean, label: string) {
  return autoRunnable ? 'Actualizar datos' : label;
}

function Operation({ action, catalog, defaults, busy, motorcycle, loadProfile, onRun }: OperationProps) {
  const [values, setValues] = useState(defaults);
  const reviewInterval = values.partType === 'Aceite' ? oilReviewSuggestion(catalog, motorcycle) : undefined;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [file, setFile] = useState<Picker.DocumentPickerAsset>();
  const [profileStatus, setProfileStatus] = useState('');

  const [catalogMake, setCatalogMake] = useState('');
  const [catalogModel, setCatalogModel] = useState('');
  const useCatalog = action.id === 'create' && catalog.length > 0;
  const choices = catalogChoices(catalog, catalogMake);
  const contextMessage = missingContext(action, values);
  const autoRunnable = canAutoRun(action, defaults);
  const autoPath = resolveAutoPath(action, defaults);
  const autoRun = useRef(onRun);
  useEffect(() => {
    autoRun.current = onRun;
  }, [onRun]);
  useEffect(() => {
    if (autoPath) {
      autoRun.current(autoPath);
    }
  }, [autoPath]);
  useEffect(() => {
    if (!loadProfile || !defaults.workshopId) return;
    let active = true;
    setProfileStatus('Cargando ficha guardada…');
    void loadProfile(defaults.workshopId).then(profile => {
      if (!active) return;
      setValues(previous => ({ ...profile, ...previous }));
      setProfileStatus('');
    }).catch(() => {
      if (active) setProfileStatus('No se pudo cargar la ficha guardada.');
    });
    return () => { active = false; };
  }, []);

  function submit() {
    if (contextMessage) { return; }
    const multipart = file ? new FormData() : undefined;
    if (file && multipart) {
      multipart.append('file', { uri: file.uri, type: file.mimeType ?? 'application/octet-stream', name: file.name } as unknown as Blob);
    }
    const request = prepare(action, operationValues(action, values), multipart);
    setErrors(request.errors);
    if (Object.keys(request.errors).length) {
      return;
    }
    if (action.method === 'DELETE') {
      Alert.alert('Eliminar motocicleta', '¿Confirmas esta operación?', [
        { text: 'Cancelar' },
        { text: 'Eliminar', onPress: () => onRun(request.path, request.body) },
      ]);
    } else {
      onRun(request.path, request.body);
    }
  }

  return (
    <View style={s.form}>
      {useCatalog && <View style={s.form}>
        <CatalogPicker label="Marca" value={catalogMake} options={choices.makes} onPick={make => {
          setCatalogMake(make);
          setCatalogModel('');
          setValues(previous => ({ ...previous, make: make === otherModel ? '' : make, model: '' }));
        }} />
        {!!catalogMake && catalogMake !== otherModel && (
          <CatalogPicker label="Modelo" value={catalogModel} options={choices.models}
            preview={model => bikeImage(catalogMake, model, findCatalogModel(catalog, { make: catalogMake, model })?.segment)} onPick={model => {
            setCatalogModel(model);
            setValues(previous => ({ ...previous, model: model === otherModel ? '' : model }));
          }} />
        )}
        {(errors.make || errors.model) && <Text style={s.error}>{errors.make ?? errors.model}</Text>}
      </View>}
      {action.fields?.filter(field => !fixedContext(field.name, defaults)
        && (field.name !== 'partName' || values.partType === 'Otra pieza')
        && (!useCatalog || showRegistrationField(field.name, catalogMake, catalogModel))).map(field =>
        <View key={field.name} style={s.form}>{renderOperationField(
          field,
          values[field.name] ?? '',
          errors[field.name],
          file,
          next => setValues({ ...values, [field.name]: next }),
          () => {
            void Picker.getDocumentAsync().then(picked => {
              if (!picked.canceled) {
                setFile(picked.assets[0]);
              }
            });
          },
        )}
        {field.name === 'reviewDueAt' && <Text style={s.muted}>Indica una fecha, un kilometraje o ambos. El primer límite genera el aviso.</Text>}
        {field.name === 'compatibility' && <Text style={s.muted}>Ejemplo: Honda | CB125F | 2024; Honda | CB125F | 2025</Text>}
        {field.name === 'reviewKilometers' && !!reviewInterval && motorcycle &&
          <Button label={'Usar referencia de catálogo (+' + distance(reviewInterval) + ')'} onPress={() => setValues(previous => ({
            ...previous, reviewKilometers: String(motorcycle.odometer_km + reviewInterval),
          }))} />}
        </View>,
      )}
      {!!contextMessage && <Text style={s.feedback}>{contextMessage}</Text>}
      {!!profileStatus && <Text style={s.feedback} accessibilityLiveRegion="polite">{profileStatus}</Text>}
      <Button label={busy ? 'Procesando…' : idleOperationLabel(autoRunnable, action.label)}
        prominent disabled={busy || Boolean(contextMessage)} onPress={submit} />
    </View>
  );
}

const s = StyleSheet.create({
  app: { flex: 1, backgroundColor: '#F7F5EF' },
  shell: { padding: 24, gap: 14, flexGrow: 1 },
  header: { minHeight: 64, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  content: { padding: 20, paddingBottom: 32 },
  mark: { width: 32, height: 32, borderRadius: 9 },
  connection: { color: '#215447', backgroundColor: '#DEEBE4', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, fontSize: 12 },
  offline: { color: '#74410C', backgroundColor: '#FBE8C7' },
  garage: { backgroundColor: ink, borderRadius: 24, padding: 22, gap: 12 },
  garageCaption: { color: '#CCDAEC', fontFamily: 'Inter_400Regular', fontSize: 13 },
  garageMetrics: { gap: 5, paddingTop: 8 },
  garageValue: { color: white, fontFamily: 'Inter_700Bold', marginBottom: 7, fontSize: 16 },
  badge: { alignSelf: 'flex-start', color: '#215447', backgroundColor: '#DEEBE4', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 4 },
  expenseBadge: { color: '#74410C', backgroundColor: '#FBE8C7' },
  garagePlate: { color: white, fontFamily: 'Inter_700Bold', fontSize: 32 },
  row: { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, backgroundColor: '#FFF' },
  rowCopy: { flexShrink: 1 },
  selectedRow: { backgroundColor: '#F9E6BD' },
  arrow: { color: '#805312', fontSize: 21 },
  actionList: { gap: 6 },
  chips: { gap: 8 },
  muted: { color: '#4B5563', fontFamily: 'Inter_400Regular', fontSize: 13 },
  pressed: { opacity: 0.72 },
  feedback: { padding: 12, borderRadius: 12, color: ink, backgroundColor: '#EBE8DE' },
  tabBar: { backgroundColor: '#FFF', borderTopWidth: 1, borderColor: '#E5E1D7', flexDirection: 'row', paddingTop: 7, paddingHorizontal: 6 },
  tab: { flex: 1, alignItems: 'center', minHeight: 50, gap: 3 },
  motoIcon: { width: 22, height: 22, tintColor: ink },
  iconLabel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  bikeThumbnail: { width: 76, height: 48, borderRadius: 8 },
  bikePortrait: { alignSelf: 'stretch', minWidth: 0, marginBottom: 10, gap: 4 },
  bikePhotoFrame: { width: '100%', aspectRatio: 1.65, maxHeight: 220, borderRadius: 12, overflow: 'hidden', backgroundColor: '#203047' },
  bikePhoto: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  creditLine: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 },
  photoCredit: { color: '#475569', fontSize: 12, textDecorationLine: 'underline', paddingVertical: 6 },
  photoCreditLight: { color: '#D6DEEA', fontSize: 12, textDecorationLine: 'underline', paddingVertical: 6 },
  tabIcon: { minWidth: 38, height: 29, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  activeTab: { backgroundColor: '#F9E6BD' },
  tabLabel: { color: '#4B5563', fontSize: 11 },
  activeTabLabel: { color: ink, fontFamily: 'Inter_700Bold' },
  pickerShell: { flex: 1, gap: 10, padding: 20, paddingTop: 48, paddingBottom: 48, backgroundColor: '#F7F5EF' },
  expensePanel: { backgroundColor: '#FFFFFF', borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: '#E4DDD0' },
  expenseHero: { backgroundColor: ink, padding: 20, gap: 8 },
  expenseCaption: { color: white, fontSize: 16, fontFamily: 'Inter_700Bold' },
  expenseTotal: { color: amber, fontSize: 32, fontFamily: 'Inter_700Bold', fontVariant: ['tabular-nums'] },
  expenseMonth: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  expenseArrow: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#26354A' },
  expenseArrowText: { color: white, fontSize: 25 },
  expensePeriod: { flex: 1, color: white, textAlign: 'center', textTransform: 'capitalize', fontFamily: 'Inter_700Bold' },
  expenseBody: { padding: 20, gap: 12, minHeight: 68 },
  expenseLabels: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6, marginBottom: 6 },
  expenseCategory: { flexShrink: 1, color: ink, textTransform: 'capitalize', fontSize: 15 },
  expenseAmount: { color: ink, fontFamily: 'Inter_700Bold', fontVariant: ['tabular-nums'] },
  expenseTrack: { backgroundColor: '#F2EAD6', height: 7, borderRadius: 4 },
  expenseBar: { backgroundColor: '#B86A00', height: 7, borderRadius: 4 },
  resultField: { gap: 3 },
  resultValue: { color: ink, fontFamily: 'Inter_400Regular', fontSize: 15 },
  brand: { color: ink, fontSize: 28, fontFamily: 'Inter_700Bold' },
  title: { color: ink, fontSize: 30, fontFamily: 'Inter_700Bold' },
  subtitle: { color: ink, fontSize: 21, fontFamily: 'Inter_700Bold' },
  label: { color: ink, fontFamily: 'Inter_700Bold', marginBottom: 4 },
  input: { borderWidth: 1, borderColor: '#8493a7', minHeight: 46, borderRadius: 8, paddingHorizontal: 12, color: ink, backgroundColor: '#fff' },
  button: { borderWidth: 1, borderColor: '#9aa9ba', borderRadius: 8, minHeight: 44, paddingHorizontal: 12, paddingVertical: 10, justifyContent: 'center' },
  primary: { backgroundColor: amber, borderColor: amber },
  disabled: { opacity: 0.5 },
  buttonText: { fontFamily: 'Inter_700Bold', color: ink },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  card: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#d9e2eb', padding: 14, gap: 12 },
  form: { gap: 12 },
  logoLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 40, height: 40 },
  invalid: { borderColor: '#a31528' },
  error: { color: '#a31528' },
});
