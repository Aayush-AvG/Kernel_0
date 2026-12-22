import Image from "next/image";
import Link from "next/link";
import styles from "./doomsday-experience.module.css";

const LOADING_IMAGE =
  "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSHGqOdNkfOywlkr9K9Hz1BFw_4582j9gnj6H1tkETa2g&s=10";

const CHIBI_IMAGE =
  "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSJkoTp_Tv2InfV6kjJCkdvI4BUSIrkxHQO5_bc7br4rj7FzCU_ALhOzlU&s=10";

const NOT_FOUND_IMAGE =
  "https://lumiere-a.akamaihd.net/v1/images/g_movies_avengersdoomsday_poster_b81ec5ee.jpeg?region=0%2C0%2C1300%2C730";

export function DoomsdayLoadingScene() {
  return (
    <main
      className={styles.loadingScreen}
      role="status"
      aria-busy="true"
      aria-label="Loading Kernel0"
    >
      <Image
        src={LOADING_IMAGE}
        alt=""
        fill
        priority
        sizes="100vw"
        className={styles.loadingImage}
      />

      <div className={styles.loadingShade} aria-hidden="true" />

      <div className={styles.loadingContent}>
        <Image
          src={CHIBI_IMAGE}
          alt="Chibi Doctor Doom illustration"
          width={128}
          height={128}
          priority
          className={styles.chibiMark}
        />

     

        <h1 className={styles.loadingTitle}>
          HOLD THE LINE.
        </h1>

        <p className={styles.loadingDescription}>
          Restoring your operational view.
        </p>

        <div className={styles.loadingProgress}>
          <div className={styles.loadingProgressTrack}>
            <span />
          </div>
        </div>
      </div>
    </main>
  );
}

export function DoomsdayNotFoundScene() {
  return (
    <main
      className={styles.notFound}
      aria-labelledby="not-found-title"
    >
      <Image
        src={NOT_FOUND_IMAGE}
        alt=""
        fill
        priority
        sizes="100vw"
        className={styles.notFoundImage}
      />

      <div className={styles.notFoundShade} aria-hidden="true" />

      <div className={styles.notFoundContent}>
       

        <p className={styles.notFoundNumber}>404</p>

        <h1 id="not-found-title" className={styles.notFoundTitle}>
          DOOM&apos;S YET
          <br />
          TO COME.
        </h1>

        <p className={styles.notFoundDescription}>
          This address doesn't exist in this timeline.
          The command network is still active. Return to a known sector.
        </p>

        <div className={styles.notFoundActions}>
          <Link href="/" className={styles.primaryAction}>
            Return to command <span aria-hidden="true">↗</span>
          </Link>

          <Link
            href="/shelters/global"
            className={styles.secondaryAction}
          >
            Global shelter map
          </Link>
        </div>
      </div>

      <span className={styles.notFoundCorner}>
        TIMELINE ERROR / 404
      </span>
    </main>
  );
}