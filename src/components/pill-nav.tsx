"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import type { LucideIcon } from "lucide-react";

export type PillNavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
};

type PillNavProps = {
  items: PillNavItem[];
  pathname: string;
};

export default function PillNav({ items, pathname }: PillNavProps) {
  const reduceMotion = useReducedMotion();

  return (
    <nav className="kernel-pill-nav" aria-label="Incident workspace">
      {items.map((item) => {
        const route = item.href.split("?")[0];
        const active = route === "/"
          ? pathname === "/"
          : pathname === route || pathname.startsWith(`${route}/`);
        const Icon = item.icon;

        return (
          <Link
            key={item.href}
            href={item.href}
            className={`kernel-pill-link${active ? " is-active" : ""}`}
            aria-current={active ? "page" : undefined}
          >
            {active && (
              <motion.span
                className="kernel-pill-active"
                layoutId="kernel-active-pill"
                transition={reduceMotion ? { duration: 0 } : {
                  type: "spring",
                  stiffness: 470,
                  damping: 38,
                  mass: 0.72,
                }}
              />
            )}
            <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
            <motion.span
              className="kernel-pill-label"
              whileHover={reduceMotion ? undefined : { y: "-100%" }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            >
              <span>{item.label}</span>
              <span aria-hidden="true">{item.label}</span>
            </motion.span>
          </Link>
        );
      })}
    </nav>
  );
}
