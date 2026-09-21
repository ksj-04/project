import Image from "next/image";

export default function Home() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-red-50 via-white to-zinc-50 px-6 py-10 font-sans">
      <main className="w-full max-w-3xl rounded-3xl border border-red-100 bg-white p-8 shadow-[0_20px_60px_rgba(153,27,27,0.08)] sm:p-12">
        <div className="mb-8 flex items-center justify-between gap-4">
          <Image
            className="h-8 w-auto"
            src="/next.svg"
            alt="Next.js logo"
            width={100}
            height={20}
            priority
          />
          <span className="rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-bold uppercase tracking-[0.2em] text-red-600">
            Starter
          </span>
        </div>

        <div className="space-y-6">
          <h1 className="max-w-xl text-3xl font-black leading-tight tracking-tight text-red-600 sm:text-4xl">
            To get started, edit the{" "}
            <code className="rounded-md bg-red-50 px-2 py-1 font-mono text-[0.9em] text-red-700 ring-1 ring-red-200">
              page.tsx
            </code>{" "}
            file.
          </h1>

          <p className="max-w-2xl text-base font-bold leading-8 text-red-600 sm:text-lg">
            Looking for a starting point or more instructions? Head over to{" "}
            <a
              href="https://vercel.com/templates?framework=next.js&utm_source=create-next-app&utm_medium=appdir-template-tw&utm_campaign=create-next-app"
              className="font-black text-red-700 underline decoration-red-300 underline-offset-4"
            >
              Templates
            </a>{" "}
            or the{" "}
            <a
              href="https://nextjs.org/learn?utm_source=create-next-app&utm_medium=appdir-template-tw&utm_campaign=create-next-app"
              className="font-black text-red-700 underline decoration-red-300 underline-offset-4"
            >
              Learning
            </a>{" "}
            center.
          </p>
        </div>

        <div className="mt-10 flex flex-col gap-4 sm:flex-row">
          <a
            className="flex h-12 items-center justify-center rounded-full bg-red-600 px-6 text-sm font-bold text-white transition-all hover:bg-red-700"
            href="https://vercel.com/new?utm_source=create-next-app&utm_medium=appdir-template-tw&utm_campaign=create-next-app"
            target="_blank"
            rel="noopener noreferrer"
          >
            Deploy Now
          </a>
          <a
            className="flex h-12 items-center justify-center rounded-full border border-red-200 bg-white px-6 text-sm font-bold text-red-700 transition-all hover:border-red-300 hover:bg-red-50"
            href="https://nextjs.org/docs?utm_source=create-next-app&utm_medium=appdir-template-tw&utm_campaign=create-next-app"
            target="_blank"
            rel="noopener noreferrer"
          >
            Documentation
          </a>
        </div>
      </main>
    </div>
  );
}
