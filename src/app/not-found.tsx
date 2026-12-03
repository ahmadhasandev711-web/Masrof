import Link from "next/link";
import { getTranslations } from "next-intl/server";

export default async function NotFoundPage() {
  const t = await getTranslations("core.notFound");

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#FAFAF7] dark:bg-[#0D1110] px-4 py-16">
      <div className="w-full max-w-md rounded-2xl border border-neutral-200 dark:border-[#26302C] bg-white dark:bg-[#161E1A] p-8 text-center shadow-sm">
        <span className="inline-flex items-center rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1 font-mono text-xs font-semibold text-emerald-700 dark:text-[#34D399]">
          404
        </span>
        <h1 className="mt-4 text-2xl font-bold text-neutral-900 dark:text-[#ECEAE4]">
          {t("title")}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-[#9AA39F]">
          {t("subtitle")}
        </p>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-xl bg-emerald-700 hover:bg-emerald-800 px-5 py-2.5 text-sm font-semibold text-white transition"
          >
            {t("backHome")}
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex items-center justify-center rounded-xl border border-neutral-200 dark:border-[#26302C] bg-neutral-50 dark:bg-[#1E2824] hover:bg-neutral-100 dark:hover:bg-[#26302C] px-5 py-2.5 text-sm font-semibold text-neutral-700 dark:text-[#ECEAE4] transition"
          >
            {t("backDashboard")}
          </Link>
        </div>
      </div>
    </main>
  );
}
