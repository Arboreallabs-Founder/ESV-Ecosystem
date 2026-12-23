import styles from '../earnings.module.css'

/** One figure in a `.stats` row. The only card style on the partner pages. */
export default function Stat({ label, value, hint, accent }: {
  label: string; value: string; hint?: string; accent?: boolean
}) {
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <span className={`${styles.statValue} ${accent ? styles.statAccent : ''}`}>{value}</span>
      {hint && <span className={styles.statHint}>{hint}</span>}
    </div>
  )
}
