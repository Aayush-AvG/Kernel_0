import type { ReactNode } from "react";

type PageHeaderProps = {
  title: string;
  description?: string;
  actions?: ReactNode;
};

export default function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <header className="flex min-w-0 flex-col justify-between gap-4 border-b border-(--line) pb-5 sm:flex-row sm:items-end">
      <div className="min-w-0">
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-.035em] text-(--ink)">{title}</h1>
        {description && <p className="mt-2 max-w-3xl text-[13px] leading-6 text-(--text-muted)">{description}</p>}
      </div>
      {actions && <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">{actions}</div>}
    </header>
  );
}
