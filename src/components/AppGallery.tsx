import { FormEvent, useMemo, useState } from 'react';
import {
  AppWindow,
  ArrowUpRight,
  Briefcase,
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  Plus,
  Search,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import {
  ConnectedApp,
  EcosystemAppLink,
  isDeprecatedPlaceholderAppUrl,
  isOwnerAccountEmail,
  isSafeHttpUrl,
  VISIBLE_ECOSYSTEM_APPS,
} from '../shared/msndigital';

export type AppGalleryCategory = 'Gestión' | 'Finanzas' | 'Personalizable';

export const APP_GALLERY_CATEGORIES: readonly AppGalleryCategory[] = [
  'Gestión',
  'Finanzas',
  'Personalizable',
];

const CATEGORY_META: Record<
  AppGalleryCategory,
  {
    subtitle: string;
    Icon: typeof Briefcase;
    accentClass: string;
  }
> = {
  Gestión: {
    subtitle: 'Portales administrativos, usuarios y flujos operativos.',
    Icon: Briefcase,
    accentClass: 'text-cyan-400',
  },
  Finanzas: {
    subtitle: 'Facturación electrónica, cobros y recibos fiscales.',
    Icon: Wallet,
    accentClass: 'text-emerald-400',
  },
  Personalizable: {
    subtitle: 'Aplicaciones propias, integraciones y paneles a medida.',
    Icon: SlidersHorizontal,
    accentClass: 'text-amber-300',
  },
};

export function normalizeAppCategory(rawCategory: string): AppGalleryCategory {
  const normalized = rawCategory
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (normalized.includes('gesti')) {
    return 'Gestión';
  }
  if (normalized.includes('finanz') || normalized.includes('factur')) {
    return 'Finanzas';
  }
  return 'Personalizable';
}

export interface ActiveAccessGrant {
  appName: string;
  url: string;
  email: string;
  grantedAt: string;
}

interface AppGalleryProps {
  variant?: 'menu' | 'full';
  accountEmail: string;
  apps: ConnectedApp[];
  appBusyId: string | null;
  verificationCodes: Record<string, string>;
  onVerificationCodeChange: (appId: string, code: string) => void;
  onRequestAccess: (appId: string) => void | Promise<void>;
  onVerifyAccess: (appId: string) => void | Promise<void>;
  onOpenLinkedApp: (app: ConnectedApp) => void | Promise<void>;
  onRevokeApp: (appId: string) => void | Promise<void>;
  // Full-view registration & navigation callbacks
  onOpenFullGallery?: () => void;
  newAppOpen?: boolean;
  onToggleNewApp?: (open: boolean) => void;
  newAppName?: string;
  onNewAppNameChange?: (value: string) => void;
  newAppUrl?: string;
  onNewAppUrlChange?: (value: string) => void;
  newAppCategory?: string;
  onNewAppCategoryChange?: (value: string) => void;
  newAppDescription?: string;
  onNewAppDescriptionChange?: (value: string) => void;
  creatingApp?: boolean;
  appFormError?: string | null;
  onCreateApp?: (e: FormEvent<HTMLFormElement>) => void | Promise<void>;
  activeAccessGrant?: ActiveAccessGrant | null;
  onDismissAccessGrant?: () => void;
}

export function AppGallery({
  variant = 'full',
  accountEmail,
  apps,
  appBusyId,
  verificationCodes,
  onVerificationCodeChange,
  onRequestAccess,
  onVerifyAccess,
  onOpenLinkedApp,
  onRevokeApp,
  onOpenFullGallery,
  newAppOpen = false,
  onToggleNewApp,
  newAppName = '',
  onNewAppNameChange,
  newAppUrl = 'https://',
  onNewAppUrlChange,
  newAppCategory = 'Gestión',
  onNewAppCategoryChange,
  newAppDescription = '',
  onNewAppDescriptionChange,
  creatingApp = false,
  appFormError = null,
  onCreateApp,
  activeAccessGrant = null,
  onDismissAccessGrant,
}: AppGalleryProps) {
  const [selectedCategory, setSelectedCategory] = useState<
    'Todas' | AppGalleryCategory
  >('Gestión');
  const [fullCategoryFilter, setFullCategoryFilter] = useState<
    'Todas' | AppGalleryCategory
  >('Todas');
  const [searchTerm, setSearchTerm] = useState('');

  const groupedApps = useMemo(() => {
    const groups: Record<AppGalleryCategory, ConnectedApp[]> = {
      Gestión: [],
      Finanzas: [],
      Personalizable: [],
    };
    for (const app of apps) {
      if (isDeprecatedPlaceholderAppUrl(app.url)) continue;
      const bucket = normalizeAppCategory(app.category);
      groups[bucket].push(app);
    }
    return groups;
  }, [apps]);

  const ownerEcosystemApps = useMemo(
    (): readonly EcosystemAppLink[] =>
      isOwnerAccountEmail(accountEmail) ? VISIBLE_ECOSYSTEM_APPS : [],
    [accountEmail],
  );

  const filteredEcosystemApps = useMemo((): EcosystemAppLink[] => {
    const q = searchTerm.trim().toLowerCase();
    return ownerEcosystemApps.filter((app) => {
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.description.toLowerCase().includes(q) ||
        app.url.toLowerCase().includes(q) ||
        app.category.toLowerCase().includes(q)
      );
    });
  }, [ownerEcosystemApps, searchTerm]);

  const filteredGroupedApps = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const groups: Record<AppGalleryCategory, ConnectedApp[]> = {
      Gestión: [],
      Finanzas: [],
      Personalizable: [],
    };
    for (const category of APP_GALLERY_CATEGORIES) {
      groups[category] = groupedApps[category].filter((app) => {
        if (!q) return true;
        return (
          app.name.toLowerCase().includes(q) ||
          app.description.toLowerCase().includes(q) ||
          app.url.toLowerCase().includes(q) ||
          app.category.toLowerCase().includes(q)
        );
      });
    }
    return groups;
  }, [groupedApps, searchTerm]);

  if (variant === 'menu') {
    const visibleCategories: AppGalleryCategory[] =
      selectedCategory === 'Todas'
        ? [...APP_GALLERY_CATEGORIES]
        : [selectedCategory];

    return (
      <div
        className="rounded-md border border-slate-800 bg-slate-900/75 p-2.5 space-y-2.5"
        aria-label="Galería de Mis Apps"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
            <AppWindow className="h-4 w-4 text-cyan-400 shrink-0" aria-hidden="true" />
            Mis Apps
          </span>
          {onOpenFullGallery && (
            <button
              type="button"
              onClick={onOpenFullGallery}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-300 hover:text-cyan-200 whitespace-nowrap shrink-0"
            >
              Ver galería
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Categorías de aplicaciones"
          className="grid grid-cols-3 gap-1"
        >
          {APP_GALLERY_CATEGORIES.map((category) => {
            const active = selectedCategory === category;
            return (
              <button
                key={category}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedCategory(category)}
                className={`px-2 py-1.5 text-[11px] font-semibold rounded transition-colors text-center truncate ${
                  active
                    ? 'bg-slate-800 text-cyan-300 border border-cyan-500/40'
                    : 'bg-slate-950/70 text-slate-300 border border-slate-800 hover:text-white hover:bg-slate-800/70'
                }`}
              >
                {category}
              </button>
            );
          })}
        </div>

        <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
          {visibleCategories.map((category) => {
            const items = groupedApps[category];
            const ecosystemItems = category === 'Gestión' ? ownerEcosystemApps : [];
            return (
              <div key={category} className="space-y-1.5">
                {ecosystemItems.map((ecoApp) => (
                  <a
                    key={ecoApp.id}
                    href={ecoApp.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/85 hover:border-cyan-400/60 hover:bg-slate-900 px-2.5 py-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">
                        {ecoApp.name}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {ecoApp.description}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 rounded whitespace-nowrap shrink-0">
                      Abrir
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </span>
                  </a>
                ))}

                {items.length === 0 && ecosystemItems.length === 0 ? (
                  <div className="rounded border border-slate-800/90 bg-slate-950/60 p-2.5 text-xs text-slate-400 space-y-1.5">
                    <p>No hay apps en {category} todavía.</p>
                    {onOpenFullGallery && (
                      <button
                        type="button"
                        onClick={onOpenFullGallery}
                        className="text-xs font-semibold text-cyan-300 hover:text-cyan-200"
                      >
                        + Ver ecosistema en {category}
                      </button>
                    )}
                  </div>
                ) : (
                  items.map((app) => {
                    const busy = appBusyId === app.id;
                    return (
                      <div
                        key={app.id}
                        className="rounded border border-slate-800 bg-slate-950/80 px-2.5 py-2 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">
                              {app.name}
                            </p>
                            <p className="text-[11px] text-slate-400 truncate">
                              {app.status === 'linked'
                                ? 'Vinculada'
                                : app.status === 'pending_verification'
                                  ? 'Código enviado a tu correo'
                                  : category}
                            </p>
                          </div>

                          {app.status === 'unlinked' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onRequestAccess(app.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 disabled:opacity-50 rounded whitespace-nowrap shrink-0"
                            >
                              <KeyRound className="h-3 w-3" aria-hidden="true" />
                              Vincular
                            </button>
                          )}

                          {app.status === 'linked' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onOpenLinkedApp(app)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 border border-emerald-500/40 bg-emerald-950/40 hover:bg-emerald-900/50 disabled:opacity-50 rounded whitespace-nowrap shrink-0"
                            >
                              Abrir
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>

                        {app.status === 'pending_verification' && (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={verificationCodes[app.id] ?? ''}
                              onChange={(e) =>
                                onVerificationCodeChange(app.id, e.target.value)
                              }
                              placeholder="Código 6 dígitos"
                              aria-label={`Código de verificación para ${app.name}`}
                              className="w-full min-w-0 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-mono tabular-nums text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onVerifyAccess(app.id)}
                              className="px-2.5 py-1 text-[11px] font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 rounded whitespace-nowrap shrink-0"
                            >
                              Verificar
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const categoriesToRender: AppGalleryCategory[] =
    fullCategoryFilter === 'Todas'
      ? [...APP_GALLERY_CATEGORIES]
      : [fullCategoryFilter];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-base sm:text-lg font-semibold text-white">
            Apps conectadas del ecosistema
          </h1>
          <p className="text-xs text-slate-400">
            Tu llave{' '}
            <span className="font-mono text-slate-200">{accountEmail}</span>{' '}
            enlaza directamente a las aplicaciones publicadas en Gestión, Finanzas y Personalizable.
          </p>
        </div>
        {onToggleNewApp && (
          <button
            type="button"
            onClick={() => onToggleNewApp(!newAppOpen)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Registrar nueva app
          </button>
        )}
      </div>

      {newAppOpen && onCreateApp && (
        <form
          onSubmit={onCreateApp}
          className="bg-slate-950/82 backdrop-blur-md border border-slate-800/90 rounded-lg p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-white">
              Registrar nueva aplicación para acceso con {accountEmail}
            </h2>
            {onToggleNewApp && (
              <button
                type="button"
                onClick={() => onToggleNewApp(false)}
                className="text-xs text-slate-400 hover:text-white whitespace-nowrap shrink-0"
              >
                Cancelar
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="app-name"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                Nombre de la app
              </label>
              <input
                id="app-name"
                type="text"
                value={newAppName}
                onChange={(e) => onNewAppNameChange?.(e.target.value)}
                placeholder="Ej. Mi Tienda en Línea"
                className="w-full rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/20"
              />
            </div>
            <div>
              <label
                htmlFor="app-url"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                URL de acceso
              </label>
              <input
                id="app-url"
                type="url"
                value={newAppUrl}
                onChange={(e) => onNewAppUrlChange?.(e.target.value)}
                placeholder="https://miapp.com"
                className="w-full rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-sm font-mono text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/20"
              />
            </div>
            <div>
              <label
                htmlFor="app-category"
                className="block text-xs font-medium text-slate-300 mb-1"
              >
                Categoría
              </label>
              <select
                id="app-category"
                value={normalizeAppCategory(newAppCategory)}
                onChange={(e) => onNewAppCategoryChange?.(e.target.value)}
                className="w-full rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/20"
              >
                {APP_GALLERY_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="app-desc"
              className="block text-xs font-medium text-slate-300 mb-1"
            >
              Descripción
            </label>
            <input
              id="app-desc"
              type="text"
              value={newAppDescription}
              onChange={(e) => onNewAppDescriptionChange?.(e.target.value)}
              placeholder="Propósito de la aplicación y permisos de cuenta"
              className="w-full rounded-md border border-slate-700 bg-slate-900/90 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/20"
            />
          </div>

          {appFormError && <p className="text-xs text-rose-400">{appFormError}</p>}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={creatingApp}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md whitespace-nowrap shrink-0"
            >
              {creatingApp ? 'Registrando...' : 'Guardar aplicación'}
            </button>
          </div>
        </form>
      )}

      {activeAccessGrant && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/70 backdrop-blur-md p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-emerald-100">
              Sesión autorizada para {activeAccessGrant.appName}
            </p>
            <p className="text-xs text-emerald-300 mt-1 font-mono tabular-nums">
              Cuenta: {activeAccessGrant.email} · Autorizado:{' '}
              {new Date(activeAccessGrant.grantedAt).toLocaleTimeString()}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {isSafeHttpUrl(activeAccessGrant.url) && (
              <a
                href={activeAccessGrant.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-md whitespace-nowrap shrink-0"
              >
                Abrir {activeAccessGrant.appName}
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
            {onDismissAccessGrant && (
              <button
                type="button"
                onClick={onDismissAccessGrant}
                className="text-xs font-medium text-emerald-200 hover:underline whitespace-nowrap shrink-0"
              >
                Cerrar aviso
              </button>
            )}
          </div>
        </div>
      )}

      {/* Search and Category Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['Todas', ...APP_GALLERY_CATEGORIES] as const).map((cat) => {
            const active = fullCategoryFilter === cat;
            const count =
              cat === 'Todas'
                ? apps.filter((app) => !isDeprecatedPlaceholderAppUrl(app.url))
                    .length + ownerEcosystemApps.length
                : cat === 'Gestión'
                  ? groupedApps[cat].length + ownerEcosystemApps.length
                  : groupedApps[cat].length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setFullCategoryFilter(cat)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-800 text-cyan-300 border-cyan-500/45'
                    : 'bg-slate-950/80 text-slate-300 border-slate-800 hover:text-white hover:bg-slate-900'
                }`}
              >
                <span>{cat}</span>
                <span className="font-mono tabular-nums text-slate-400">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar aplicación conectable..."
            aria-label="Buscar aplicación conectable"
            className="w-full rounded-md border border-slate-800 bg-slate-950/90 pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
          />
        </div>
      </div>

      {/* Categorized Sections: Gestión, Finanzas, Personalizable */}
      <div className="space-y-5">
        {categoriesToRender.map((category) => {
          const meta = CATEGORY_META[category];
          const Icon = meta.Icon;
          const items = filteredGroupedApps[category];
          const ecosystemItems =
            category === 'Gestión' ? filteredEcosystemApps : [];
          const totalCategoryItems = items.length + ecosystemItems.length;

          return (
            <section
              key={category}
              className="bg-slate-950/80 backdrop-blur-md border border-slate-800/90 rounded-lg overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2 bg-slate-900/40">
                <div className="flex items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 ${meta.accentClass} shrink-0`}
                    aria-hidden="true"
                  />
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      {category}
                    </h2>
                    <p className="text-xs text-slate-400">{meta.subtitle}</p>
                  </div>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {totalCategoryItems} {totalCategoryItems === 1 ? 'app' : 'apps'}
                </span>
              </div>

              {totalCategoryItems === 0 ? (
                <div className="p-6 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-slate-400">
                    {searchTerm.trim()
                      ? `No hay coincidencias en ${category} para "${searchTerm.trim()}".`
                      : `Aún no hay enlaces registrados en la categoría ${category}.`}
                  </p>
                  {onToggleNewApp && !searchTerm.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        onNewAppCategoryChange?.(category);
                        onToggleNewApp(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-cyan-300 border border-cyan-500/40 hover:bg-cyan-950/40 rounded-md whitespace-nowrap shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Registrar en {category}
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80">
                  {ecosystemItems.map((ecoApp) => (
                    <a
                      key={ecoApp.id}
                      href={ecoApp.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5 hover:bg-slate-900/55 transition-colors group"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <h3 className="text-base font-semibold text-white group-hover:text-cyan-300 transition-colors">
                            {ecoApp.name}
                          </h3>
                          <span className="text-slate-600" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-cyan-300 font-medium">
                            {ecoApp.category}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300">
                          {ecoApp.description}
                        </p>
                        <p className="text-xs font-mono tabular-nums text-cyan-300/85 truncate">
                          {ecoApp.url}
                        </p>
                      </div>

                      <span className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 group-hover:from-cyan-300 group-hover:to-emerald-300 rounded-md whitespace-nowrap shrink-0 self-start lg:self-center">
                        Abrir aplicación
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    </a>
                  ))}
                  {items.map((app) => {
                    const busy = appBusyId === app.id;
                    return (
                      <div
                        key={app.id}
                        className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <h3 className="text-base font-semibold text-white">
                              {app.name}
                            </h3>
                            <span className="text-slate-600" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-slate-300">{category}</span>
                            <span className="text-slate-600" aria-hidden="true">
                              ·
                            </span>
                            {app.status === 'linked' ? (
                              <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
                                <CheckCircle2
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                Vinculada ({app.linkedEmail})
                              </span>
                            ) : app.status === 'pending_verification' ? (
                              <span className="inline-flex items-center gap-1 font-medium text-amber-300">
                                <Clock
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                Código enviado a tu correo
                              </span>
                            ) : (
                              <span className="text-slate-400">Sin vincular</span>
                            )}
                          </div>
                          <p className="text-xs text-slate-300">
                            {app.description}
                          </p>
                          <p className="text-xs font-mono tabular-nums text-slate-400 truncate">
                            {app.url}
                            {app.lastAccessedAt &&
                              ` · Último acceso: ${new Date(app.lastAccessedAt).toLocaleString()}`}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {app.status === 'unlinked' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onRequestAccess(app.id)}
                              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
                            >
                              <KeyRound
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              Vincular con @msndigital.com
                            </button>
                          )}

                          {app.status === 'pending_verification' && (
                            <>
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                value={verificationCodes[app.id] ?? ''}
                                onChange={(e) =>
                                  onVerificationCodeChange(app.id, e.target.value)
                                }
                                placeholder="Código 6 dígitos"
                                aria-label={`Código de verificación para ${app.name}`}
                                className="w-36 rounded-md border border-slate-700 bg-slate-900/90 px-3 py-1.5 text-xs font-mono tabular-nums text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void onVerifyAccess(app.id)}
                                className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md whitespace-nowrap shrink-0"
                              >
                                Verificar
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void onRequestAccess(app.id)}
                                className="px-3 py-2 text-xs font-medium text-slate-200 border border-slate-700 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0"
                              >
                                Reenviar
                              </button>
                            </>
                          )}

                          {app.status === 'linked' && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void onOpenLinkedApp(app)}
                                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-gradient-to-r from-cyan-400 to-emerald-400 hover:from-cyan-300 hover:to-emerald-300 rounded-md whitespace-nowrap shrink-0"
                              >
                                Acceder a la app
                                <ExternalLink
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void onRevokeApp(app.id)}
                                className="px-3 py-2 text-xs font-medium text-slate-300 border border-slate-700 hover:text-rose-300 hover:border-rose-500/40 rounded-md whitespace-nowrap shrink-0"
                              >
                                Revocar
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
