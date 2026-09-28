"use client";

import { useState } from "react";
import Image from "next/image";

const backgrounds = [
  { name: "흰색", className: "bg-white", swatch: "bg-white border-gray-300" },
  { name: "빨강", className: "bg-red-500", swatch: "bg-red-500 border-red-600" },
  { name: "노랑", className: "bg-yellow-300", swatch: "bg-yellow-300 border-yellow-400" },
  { name: "파랑", className: "bg-blue-500", swatch: "bg-blue-500 border-blue-600" },
];

const textColors = [
  { name: "검정", main: "text-gray-900", strong: "text-black", decoration: "decoration-gray-400", swatch: "bg-gray-900 border-black" },
  { name: "빨강", main: "text-red-600", strong: "text-red-700", decoration: "decoration-red-300", swatch: "bg-red-500 border-red-600" },
  { name: "노랑", main: "text-yellow-500", strong: "text-yellow-600", decoration: "decoration-yellow-300", swatch: "bg-yellow-300 border-yellow-400" },
  { name: "파랑", main: "text-blue-600", strong: "text-blue-700", decoration: "decoration-blue-300", swatch: "bg-blue-500 border-blue-600" },
];

type Option = { name: string; swatch: string };

function ColorPicker<T extends Option>({
  label,
  options,
  selected,
  onSelect,
}: {
  label: string;
  options: T[];
  selected: T;
  onSelect: (option: T) => void;
}) {
  return (
    <div className="flex items-center gap-2 rounded-full bg-white/90 p-2 shadow-md">
      <span className="px-2 text-sm font-bold text-gray-700">{label}</span>
      {options.map((option) => (
        <button
          key={option.name}
          type="button"
          onClick={() => onSelect(option)}
          aria-pressed={selected.name === option.name}
          className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-bold transition-all ${
            selected.name === option.name
              ? "bg-gray-900 text-white"
              : "text-gray-700 hover:bg-gray-100"
          }`}
        >
          <span className={`h-4 w-4 rounded-full border ${option.swatch}`} />
          {option.name}
        </button>
      ))}
    </div>
  );
}

export default function Home() {
  const [background, setBackground] = useState(backgrounds[0]);
  const [textColor, setTextColor] = useState(textColors[1]);

  return (
    <div
      className={`flex min-h-screen flex-1 flex-col items-center justify-center gap-6 px-6 py-10 font-sans transition-colors duration-300 ${background.className}`}
    >
      <div className="flex flex-col items-center gap-3">
        <ColorPicker
          label="배경색"
          options={backgrounds}
          selected={background}
          onSelect={setBackground}
        />
        <ColorPicker
          label="글자색"
          options={textColors}
          selected={textColor}
          onSelect={setTextColor}
        />
      </div>

      <main className="w-full max-w-3xl rounded-3xl border border-red-100 bg-white p-8 shadow-[0_20px_60px_rgba(153,27,27,0.05)] sm:p-12">
        <div className="mb-8 flex items-center justify-between gap-4">
          <Image
            className="h-8 w-auto"
            src="/next.svg"
            alt="Next.js logo"
            width={100}
            height={20}
            priority
          />
          <span className={`rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-bold uppercase tracking-[0.2em] ${textColor.main}`}>
            Starter
          </span>
        </div>

        <div className="space-y-6">
          <h1 className={`max-w-xl text-3xl font-black leading-tight tracking-tight ${textColor.main} sm:text-4xl`}>
            To get started, edit the{" "}
            <code className={`rounded-md bg-red-50 px-2 py-1 font-mono text-[0.9em] ${textColor.strong} ring-1 ring-red-200`}>
              page.tsx
            </code>{" "}
            file.
          </h1>

          <p className={`max-w-2xl text-base font-bold leading-8 ${textColor.main} sm:text-lg`}>
            Looking for a starting point or more instructions? Head over to{" "}
            <a
              href="https://vercel.com/templates?framework=next.js&utm_source=create-next-app&utm_medium=appdir-template-tw&utm_campaign=create-next-app"
              className={`font-black ${textColor.strong} underline ${textColor.decoration} underline-offset-4`}
            >
              Templates
            </a>{" "}
            or the{" "}
            <a
              href="https://nextjs.org/learn?utm_source=create-next-app&utm_medium=appdir-template-tw&utm_campaign=create-next-app"
              className={`font-black ${textColor.strong} underline ${textColor.decoration} underline-offset-4`}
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
            className={`flex h-12 items-center justify-center rounded-full border border-red-200 bg-white px-6 text-sm font-bold ${textColor.strong} transition-all hover:border-red-300 hover:bg-red-50`}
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
