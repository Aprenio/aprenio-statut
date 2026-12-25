/* =====================================================================
   TEMPS DE RÉPONSE (Kevin, 04/12/2026, amélioration 4 : voir les lenteurs monter avant qu'elles deviennent une panne,
   comme pendant le QCM de la E95) : une petite courbe par service, toutes sur la même échelle pour les comparer d'un
   coup d'œil ; 24 heures (chaque vérification) ou 7 jours (médiane par heure). Au survol, au toucher ou au clavier
   (flèches) : une ligne de lecture et la valeur, en haut à droite de la courbe ; les échecs en rouge sous la courbe ;
   le seuil de lenteur (3 s) en pointillés quand l'échelle l'atteint. En texte : médiane, plus lent, échecs, et le
   tableau des valeurs par heure ou par jour. Rien ne s'affiche tant qu'aucune mesure n'est arrivée.
   ===================================================================== */
import { ChevronRight } from 'lucide-react'
import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { Bascule } from '@/components/bascule'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatHeure } from './modele'
import { Bloc } from './PageDeStatut'
import { DUREE_PERIODE, SEUIL_LENT_MS, TROU_PERIODE, echelleCommune, formatMs, pointsDe, resumeTemps, valeursRegroupees, type Periode, type Point, type Temps, type TempsService } from './temps'
import { useStatut } from './useStatut'

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'
const PERIODES = [
  { id: 'jour', mot: '24 heures' },
  { id: 'semaine', mot: '7 jours' },
] as const
const JOUR_HEURE = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const JOUR_LONG = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })

/** L'instant d'un point : l'heure (24 heures), ou le jour et l'heure (7 jours). */
const quand = (p: Point, periode: Periode) => (periode === 'jour' ? formatHeure(p.t * 1000) : JOUR_HEURE.format(new Date(p.t * 1000)))
const echecs = (n: number) => (n ? `${n} échec${n > 1 ? 's' : ''}` : 'aucun échec')

export function TempsDeReponse({ charger, intervalleMs = 5 * 60_000 }: { charger: (signal: AbortSignal) => Promise<Temps>; intervalleMs?: number }) {
  const { donnees } = useStatut(charger, intervalleMs)
  const [periode, setPeriode] = useState<Periode>('jour')
  if (!donnees?.services.length) return null
  // la sonde arrondit l'instant de chaque mesure à la seconde : la dernière (celle de genereLe) reste dans la fenêtre
  const fin = Math.ceil(Date.parse(donnees.genereLe) / 1000)
  const debut = fin - DUREE_PERIODE[periode]
  const series = donnees.services.map((s) => ({ s, points: pointsDe(s, periode).filter((p) => p.t >= debut && p.t <= fin) }))
  const yMax = echelleCommune(series.flatMap((x) => x.points))
  return (
    <Bloc titre="Temps de réponse" action={<Bascule<Periode> libelle="Période de la courbe" choix={PERIODES} valeur={periode} choisir={setPeriode} />}>
      <p className="-mt-2 text-xs text-muted-foreground">
        {periode === 'jour' ? 'Chaque vérification' : 'La médiane de chaque heure'}, à la même échelle pour tous les services
        {yMax >= SEUIL_LENT_MS ? ' ; en pointillés, le seuil de lenteur (3 s)' : ''}.
      </p>
      <ul aria-label="Courbes des temps de réponse" className="-my-1 divide-y">
        {series.map(({ s, points }) => (
          <li key={s.id} className="py-4 first:pt-1 last:pb-1">
            <Courbe nom={s.nom} points={points} debut={debut} fin={fin} yMax={yMax} periode={periode} />
          </li>
        ))}
      </ul>
      <TableauValeurs series={series} periode={periode} />
    </Bloc>
  )
}

/** Le tracé (coupé aux échecs et aux trous : la sonde n'est pas passée) et l'aire sous la courbe, en coordonnées 1000 × 100. */
function traceCourbe(points: readonly Point[], x: (t: number) => number, y: (ms: number) => number, trou: number): { trace: string; aire: string } {
  let trace = ''
  let aire = ''
  let segment: Point[] = []
  const fermer = () => {
    if (!segment.length) return
    const xy = segment.map((p) => [x(p.t), y(p.ms ?? 0)] as const)
    if (xy.length === 1) xy.push([xy[0][0] + 0.5, xy[0][1]])
    const ligne = xy.map(([a, b], k) => `${k ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join('')
    trace += ligne
    aire += `M${xy[0][0].toFixed(1)} 100${ligne.replace(/^M/, 'L')}L${xy[xy.length - 1][0].toFixed(1)} 100Z`
    segment = []
  }
  let precedent: Point | null = null
  for (const p of points) {
    if (p.ms === null || (precedent && p.t - precedent.t > trou)) fermer()
    if (p.ms !== null) segment.push(p)
    precedent = p
  }
  fermer()
  return { trace, aire }
}

/** L'indice du point le plus proche d'un instant (points rangés dans l'ordre du temps). */
function plusProche(points: readonly Point[], t: number): number {
  let bas = 0
  let haut = points.length - 1
  while (bas < haut) {
    const m = (bas + haut) >> 1
    if (points[m].t < t) bas = m + 1
    else haut = m
  }
  return bas > 0 && Math.abs(points[bas - 1].t - t) <= Math.abs(points[bas].t - t) ? bas - 1 : bas
}

function Courbe({ nom, points, debut, fin, yMax, periode }: { nom: string; points: Point[]; debut: number; fin: number; yMax: number; periode: Periode }) {
  const [actif, setActif] = useState<number | null>(null)
  const zone = useRef<HTMLDivElement>(null)
  const idAide = useId()
  const resume = resumeTemps(points)
  const x = (t: number) => ((t - debut) / (fin - debut)) * 1000
  const y = (ms: number) => 100 - (Math.min(ms, yMax) / yMax) * 100
  const { trace, aire } = traceCourbe(points, x, y, TROU_PERIODE[periode])
  const p = actif !== null && actif < points.length ? points[actif] : null

  const viser = (clientX: number) => {
    const r = zone.current?.getBoundingClientRect()
    if (!r?.width || !points.length) return
    setActif(plusProche(points, debut + ((clientX - r.left) / r.width) * (fin - debut)))
  }
  const clavier = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') return setActif(null)
    const n = points.length
    const ici = actif ?? n
    const cibles: Record<string, number> = { ArrowLeft: ici - 1, ArrowRight: ici + 1, Home: 0, End: n - 1, PageUp: ici - 12, PageDown: ici + 12 }
    if (!n || !(e.key in cibles)) return
    e.preventDefault()
    setActif(Math.max(0, Math.min(n - 1, cibles[e.key])))
  }

  const duree = periode === 'jour' ? '24 heures' : '7 jours'
  const lecture = p
    ? `${quand(p, periode)} · ${p.ms === null ? 'échec' : formatMs(p.ms)}${periode === 'semaine' && p.echecs ? ` · ${echecs(p.echecs)}` : ''}`
    : resume.mediane !== null
      ? `médiane ${formatMs(resume.mediane)}`
      : 'aucune mesure'
  const plusLent = resume.plusLent?.ms != null ? `le plus lent ${formatMs(resume.plusLent.ms)} (${quand(resume.plusLent, periode)})` : null
  const description = `${nom}, temps de réponse sur ${duree} : ${resume.mediane !== null ? `médiane ${formatMs(resume.mediane)}` : 'aucune mesure'}${plusLent ? `, ${plusLent}` : ''}, ${echecs(resume.echecs)}.`

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="min-w-0 truncate font-medium">{nom}</h3>
        <p aria-live="polite" className="shrink-0 text-sm text-muted-foreground tabular-nums">
          {lecture}
        </p>
      </div>
      <div className="mt-2 flex gap-2">
        <div aria-hidden="true" className="flex w-10 shrink-0 flex-col justify-between text-right text-[11px] leading-none text-muted-foreground tabular-nums">
          <span>{formatMs(yMax)}</span>
          <span>{formatMs(yMax / 2)}</span>
          <span>0</span>
        </div>
        <div
          ref={zone}
          role="group"
          aria-label={description}
          aria-describedby={idAide}
          tabIndex={0}
          onKeyDown={clavier}
          onPointerMove={(e) => viser(e.clientX)}
          onPointerDown={(e) => viser(e.clientX)}
          onPointerLeave={() => setActif(null)}
          onBlur={() => setActif(null)}
          className={`relative h-20 min-w-0 flex-1 cursor-crosshair touch-pan-y rounded-sm ${FOCUS}`}
        >
          <svg aria-hidden="true" viewBox="0 0 1000 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
            {[0, 50, 100].map((g) => (
              <line key={g} x1="0" x2="1000" y1={g} y2={g} stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            ))}
            {yMax >= SEUIL_LENT_MS && (
              <line x1="0" x2="1000" y1={y(SEUIL_LENT_MS)} y2={y(SEUIL_LENT_MS)} stroke="var(--alerte)" strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
            )}
            <path d={aire} fill="var(--courbe-fond)" />
            <path d={trace} fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            {points
              .filter((q) => q.echecs > 0)
              .map((q) => (
                <rect key={q.t} data-echec="" x={x(q.t) - 2} y={92} width={4} height={8} fill="var(--danger)" />
              ))}
          </svg>
          {p && (
            <>
              <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px bg-muted-foreground/60" style={{ left: `${x(p.t) / 10}%` }} />
              {p.ms !== null && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary"
                  style={{ left: `${x(p.t) / 10}%`, top: `${y(p.ms)}%` }}
                />
              )}
            </>
          )}
        </div>
      </div>
      <div className="mt-1 flex justify-between pl-12 text-[11px] text-muted-foreground">
        <span>{periode === 'jour' ? 'Il y a 24 heures' : 'Il y a 7 jours'}</span>
        <span>Maintenant</span>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">
        {plusLent ? `${plusLent[0].toUpperCase()}${plusLent.slice(1)} · ` : ''}
        {echecs(resume.echecs)}
      </p>
      <p id={idAide} className="sr-only">
        Flèches gauche et droite : parcourir les mesures.
      </p>
    </div>
  )
}

/** Les valeurs en tableau : la médiane de chaque heure (24 heures) ou de chaque jour (7 jours), par service. */
function TableauValeurs({ series, periode }: { series: { s: TempsService; points: Point[] }[]; periode: Periode }) {
  const colonnes = series.map(({ s, points }) => ({ id: s.id, nom: s.nom, valeurs: new Map(valeursRegroupees(points, periode).map((v) => [v.cle, v])) }))
  const lignes = valeursRegroupees(
    series.flatMap((x) => x.points),
    periode,
  )
  return (
    <details className="group border-t pt-3.5">
      <summary className={`flex w-fit cursor-pointer list-none items-center gap-1.5 rounded text-sm font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden ${FOCUS}`}>
        <ChevronRight aria-hidden="true" className="size-3.5 group-open:rotate-90 motion-safe:transition-transform" />
        Voir les valeurs ({periode === 'jour' ? 'médiane de chaque heure' : 'médiane de chaque jour'})
      </summary>
      <Table className="mt-2 text-xs tabular-nums [&_tr>*:first-child]:pl-0 [&_tr>*:last-child]:pr-0">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col" className="h-8 text-muted-foreground">
              {periode === 'jour' ? 'Heure' : 'Jour'}
            </TableHead>
            {colonnes.map((c) => (
              <TableHead key={c.id} scope="col" className="h-8 text-right text-muted-foreground">
                {c.nom}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {lignes.map((l) => (
            <TableRow key={l.cle}>
              <TableHead scope="row" className="h-auto py-1.5 font-normal text-muted-foreground">
                {periode === 'jour' ? `${new Date(l.t * 1000).getHours()} h` : JOUR_LONG.format(new Date(l.t * 1000))}
              </TableHead>
              {colonnes.map((c) => {
                const v = c.valeurs.get(l.cle)
                return (
                  <TableCell key={c.id} className="py-1.5 text-right">
                    {v?.echecs ? <span className="text-danger">{echecs(v.echecs)} · </span> : null}
                    {v?.ms != null ? formatMs(v.ms) : '—'}
                  </TableCell>
                )
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </details>
  )
}
