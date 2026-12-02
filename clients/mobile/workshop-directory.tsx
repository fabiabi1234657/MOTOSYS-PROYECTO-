import { useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Location from 'expo-location';
import type { Api } from '../shared/api.ts';
import { readableDate, type Bike } from '../shared/garage.ts';
import {
  availabilityLabels, directoryFilters, directoryLinks, initialDirectoryFilters, origins,
  searchWorkshops, stockNeedsConfirmation, workshopType, type Coordinates, type DirectoryFilters,
  type DirectoryItem, type DirectoryPage,
} from '../shared/workshop-directory.ts';

type Search = { filters: DirectoryFilters; location?: Coordinates };

async function phoneLocation(): Promise<Coordinates> {
  if (!(await Location.requestForegroundPermissionsAsync()).granted) {
    throw new Error('El permiso de ubicación está desactivado. Busca por ciudad o barrio.');
  }
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    const { coords } = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<never>((_, reject) => {
        deadline = setTimeout(() => reject(new Error('No se pudo obtener tu ubicación a tiempo. Busca por ciudad o barrio.')), 10000);
      }),
    ]);
    return coords;
  } finally {
    clearTimeout(deadline);
  }
}

function ActionButton({ label, onPress, selected = false, disabled = false }: Readonly<{
  label: string; onPress: () => void; selected?: boolean; disabled?: boolean;
}>) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled, selected }}
    disabled={disabled} onPress={onPress} style={[s.button, selected && s.selected, disabled && s.disabled]}>
    <Text style={s.buttonLabel}>{label}</Text>
  </Pressable>;
}

export function WorkshopDirectory({ api, motorcycle, online }: Readonly<{
  api: Api; motorcycle?: Bike; online: boolean;
}>) {
  const [filters, setFilters] = useState(() => initialDirectoryFilters(motorcycle));
  const [lastSearch, setLastSearch] = useState<Search>();
  const [result, setResult] = useState<DirectoryPage>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(false);

  async function run(nearby = false, more = false) {
    if (!online || running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      const search = more && lastSearch ? lastSearch : { filters, location: nearby ? await phoneLocation() : undefined };
      const page = await searchWorkshops(api, search.filters, search.location, more ? result?.nextOffset ?? 0 : 0);
      setLastSearch(search);
      setResult(more ? { ...page, items: [...(result?.items ?? []), ...page.items] } : page);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo completar la búsqueda.');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  const message = busy ? 'Buscando talleres…' : error
    || (!online ? 'Conéctate a internet para buscar talleres y repuestos.' : '')
    || (result?.items.length === 0 ? 'No encontramos talleres o repuestos con esos filtros.' : '');
  return <View style={s.stack}>
    <View style={s.card}>
      {directoryFilters.map(([field, label]) => <View key={field} style={s.field}>
        <Text style={s.label}>{label}</Text>
        <TextInput accessibilityLabel={label} style={s.input} value={filters[field]}
          keyboardType={field === 'year' ? 'number-pad' : 'default'}
          onChangeText={value => setFilters(previous => ({ ...previous, [field]: value }))} />
      </View>)}
      <Text style={s.label}>Tipo de taller</Text>
      <View style={s.row}>
        {([['', 'Todos'], ['AUTHORIZED', 'Autorizados'], ['INDEPENDENT', 'Independientes']] as const).map(([kind, label]) =>
          <ActionButton key={label} label={label} selected={kind === filters.kind}
            onPress={() => setFilters(previous => ({ ...previous, kind }))} />)}
      </View>
      <View style={s.row}>
        <ActionButton label="Buscar" selected disabled={busy || !online} onPress={() => void run()} />
        <ActionButton label="Buscar cerca de mí" disabled={busy || !online} onPress={() => void run(true)} />
        <ActionButton label="Limpiar filtros" disabled={busy} onPress={() => {
          setFilters(initialDirectoryFilters());
          setResult(undefined);
          setLastSearch(undefined);
          setError('');
        }} />
      </View>
    </View>
    {!!message && <Text style={s.body} accessibilityLiveRegion="polite">{message}</Text>}
    {result?.items.map(item => <DirectoryCard key={item.workshopId + ':' + (item.sku ?? '')} item={item} onError={setError} />)}
    {result && result.nextOffset !== null && <ActionButton label="Ver más resultados" disabled={busy || !online}
      onPress={() => void run(false, true)} />}
  </View>;
}

function DirectoryCard({ item, onError }: Readonly<{ item: DirectoryItem; onError: (message: string) => void }>) {
  const links = directoryLinks(item.profile);
  const [expanded, setExpanded] = useState(false);
  function open(url: string) {
    void Linking.openURL(url).catch(() => onError('No se pudo abrir el enlace en el teléfono.'));
  }
  return <View style={s.card}>
    <Text style={s.type}>{workshopType(item)}</Text>
    <Text accessibilityRole="header" style={s.heading}>{item.workshopName}</Text>
    <Text style={s.body}>{item.profile.address} · {item.profile.neighborhood}, {item.profile.city}
      {item.distanceKm !== null ? ' · A ' + item.distanceKm.toLocaleString('es-CO') + ' km aprox.' : ''}</Text>
    {item.listing && <>
      <Text style={s.label}>{item.partName}</Text>
      <Text style={s.body}>{item.listing.manufacturer} · {origins[item.listing.origin]}</Text>
      <Text style={s.body}>{availabilityLabels[item.listing.availability]}
        {item.stockUpdatedAt ? ' · Actualizado el ' + readableDate(item.stockUpdatedAt) : ''}</Text>
      {stockNeedsConfirmation(item.stockUpdatedAt) && <Text style={s.body}>Confirma con el taller antes de ir.</Text>}
      <Text style={s.body}>Garantía: {item.listing.warranty ?? 'Consulta con el taller'}</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={s.button}>
        <Text style={s.buttonLabel}>Compatibilidad declarada por el taller</Text>
      </Pressable>
      {expanded && item.listing.compatibility.map((row, index) =>
        <Text key={index} style={s.body}>{row.make} {row.model} · {row.year}</Text>)}
    </>}
    <View style={s.row}>
      <ActionButton label="Cómo llegar" onPress={() => open(links.maps)} />
      {links.phone && <ActionButton label="Llamar" onPress={() => open(links.phone!)} />}
      {links.whatsapp && <ActionButton label="WhatsApp" onPress={() => open(links.whatsapp!)} />}
    </View>
  </View>;
}

const s = StyleSheet.create({
  stack: { gap: 12 },
  card: { gap: 10, padding: 14, borderWidth: 1, borderColor: '#D9E2EB', borderRadius: 14, backgroundColor: '#FFF' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  field: { gap: 5 },
  input: { minHeight: 44, borderWidth: 1, borderColor: '#94A3B8', borderRadius: 8, paddingHorizontal: 10, color: '#0F172A' },
  label: { color: '#0F172A', fontFamily: 'Inter_600SemiBold', fontSize: 15 },
  body: { color: '#334155', fontFamily: 'Inter_400Regular', fontSize: 15 },
  heading: { color: '#0F172A', fontFamily: 'Inter_700Bold', fontSize: 19 },
  type: { color: '#215447', fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 9, backgroundColor: '#F1F5F9' },
  buttonLabel: { color: '#0F172A', fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  selected: { backgroundColor: '#F9E6BD' },
  disabled: { opacity: .6 },
});
