import { useState } from 'react';
import type { Api } from '../../shared/api.ts';
import { readableDate, type Bike } from '../../shared/garage.ts';
import {
  availabilityLabels, directoryFilters, directoryLinks, initialDirectoryFilters, origins,
  searchWorkshops, stockNeedsConfirmation, workshopType, type Coordinates, type DirectoryFilters,
  type DirectoryItem, type DirectoryPage,
} from '../../shared/workshop-directory.ts';

type Search = { filters: DirectoryFilters; location?: Coordinates };

function browserLocation(): Promise<Coordinates> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('La ubicación no está disponible. Busca por ciudad o barrio.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(({ coords }) => resolve(coords),
      () => reject(new Error('No se pudo usar tu ubicación. Busca por ciudad o barrio.')),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 0 });
  });
}

export function WorkshopDirectory({ api, motorcycle }: Readonly<{ api: Api; motorcycle?: Bike }>) {
  const [filters, setFilters] = useState(() => initialDirectoryFilters(motorcycle));
  const [lastSearch, setLastSearch] = useState<Search>();
  const [result, setResult] = useState<DirectoryPage>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(nearby = false, more = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const search = more && lastSearch ? lastSearch : { filters, location: nearby ? await browserLocation() : undefined };
      const page = await searchWorkshops(api, search.filters, search.location, more ? result?.nextOffset ?? 0 : 0);
      setLastSearch(search);
      setResult(more ? { ...page, items: [...(result?.items ?? []), ...page.items] } : page);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo completar la búsqueda.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="directory" aria-label="Directorio de talleres y repuestos">
    <form className="detail directory-form" onSubmit={event => { event.preventDefault(); void run(); }}>
      <div className="directory-filters">
        {directoryFilters.map(([field, label]) => <label key={field}>
          {label}<input inputMode={field === 'year' ? 'numeric' : 'text'} value={filters[field]}
            onChange={event => setFilters({ ...filters, [field]: event.target.value })} />
        </label>)}
        <label>Tipo de taller<select value={filters.kind} onChange={event => setFilters({ ...filters, kind: event.target.value })}>
          <option value="">Todos</option>
          <option value="AUTHORIZED">Servicios autorizados</option>
          <option value="INDEPENDENT">Afiliados independientes</option>
        </select></label>
      </div>
      <div className="directory-controls">
        <button type="submit" className="primary" disabled={busy}>Buscar</button>
        <button type="button" disabled={busy} onClick={() => void run(true)}>Buscar cerca de mí</button>
        <button type="button" disabled={busy} onClick={() => {
          setFilters(initialDirectoryFilters());
          setResult(undefined);
          setError('');
          setLastSearch(undefined);
        }}>Limpiar filtros</button>
      </div>
    </form>
    <div role="status">{busy ? 'Buscando talleres…' : error || (result?.items.length === 0 ? 'No encontramos talleres o repuestos con esos filtros.' : '')}</div>
    <div className="directory-results">
      {result?.items.map(item => <DirectoryCard key={item.workshopId + ':' + (item.sku ?? '')} item={item} />)}
    </div>
    {result && result.nextOffset !== null && <button type="button" disabled={busy} onClick={() => void run(false, true)}>Ver más resultados</button>}
  </section>;
}

function DirectoryCard({ item }: Readonly<{ item: DirectoryItem }>) {
  const links = directoryLinks(item.profile);
  const stockOld = stockNeedsConfirmation(item.stockUpdatedAt);
  return <article className="detail directory-card">
    <p className="directory-type">{workshopType(item)}</p>
    <h2>{item.workshopName}</h2>
    <p>{item.profile.address} · {item.profile.neighborhood}, {item.profile.city}
      {item.distanceKm !== null && <> · A {item.distanceKm.toLocaleString('es-CO')} km aprox.</>}</p>
    {item.listing && <>
      <h3>{item.partName}</h3>
      <p>{item.listing.manufacturer} · {origins[item.listing.origin]}</p>
      <p><strong>{availabilityLabels[item.listing.availability]}</strong>
        {item.stockUpdatedAt && <> · Actualizado el {readableDate(item.stockUpdatedAt)}</>}</p>
      {stockOld && <p>Confirma con el taller antes de ir.</p>}
      <p>Garantía: {item.listing.warranty ?? 'Consulta con el taller'}</p>
      <details>
        <summary>Compatibilidad declarada por el taller</summary>
        <ul>{item.listing.compatibility.map((row, index) =>
          <li key={index}>{row.make} {row.model} · {row.year}</li>)}</ul>
      </details>
    </>}
    <div className="directory-controls">
      <a target="_blank" rel="noreferrer" href={links.maps}>Cómo llegar</a>
      {links.phone && <a href={links.phone}>Llamar</a>}
      {links.whatsapp && <a target="_blank" rel="noreferrer" href={links.whatsapp}>WhatsApp</a>}
    </div>
  </article>;
}
