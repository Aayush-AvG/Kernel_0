"use client";

import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import { AnimatePresence, motion } from "motion/react";
import styles from "./doomsday-experience.module.css";

const ARRIVAL_IMAGE =
  "https://lumiere-a.akamaihd.net/v1/images/g_disneymovies_avengersdoomsday_dr_doom_6cc246af.jpeg?region=0%2C0%2C1300%2C730";

export default function DoomsdayArrival({
  children,
}: {
  children: ReactNode;
}) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    if (reducedMotion) {
      setVisible(false);
      return;
    }

    const timer = window.setTimeout(() => setVisible(false), 3000);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <>
      {children}

      <AnimatePresence>
        {visible && (
          <motion.main
            className={styles.arrival}
            aria-label="Kernel0 introduction"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, y: -18 }}
            transition={{ duration: 0.65, ease: "easeInOut" }}
          >
            <Image
              src={ARRIVAL_IMAGE}
              alt=""
              fill
              priority
              sizes="100vw"
              className={styles.arrivalImage}
            />

            <div className={styles.arrivalShade} aria-hidden="true" />

            <div className={styles.arrivalTopline}>
             

              <button
                type="button"
                className={styles.skipIntro}
                onClick={() => setVisible(false)}
              >
                Skip intro <span aria-hidden="true">↗</span>
              </button>
            </div>

            <motion.div
              className={styles.arrivalCopy}
              initial={{ opacity: 0, y: 22 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, delay: 0.2 }}
            >
            

              <h1 className={styles.arrivalTitle}>
                THE WORLD
                <br />
                <span>WON&apos;T WAIT.</span>
              </h1>

             

              <div className={styles.arrivalProgress}>
                <span />
              </div>
            </motion.div>

           
          </motion.main>
        )}
      </AnimatePresence>
    </>
  );
}