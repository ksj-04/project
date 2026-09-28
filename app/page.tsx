"use client";

import { useState } from "react";
import Link from "next/link";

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

const highlights = [
  { title: "서울 구로구 캠퍼스", text: "서울 구로구에 자리해 지하철 1호선 구일역에서 가깝고 통학하기 편리합니다." },
  { title: "실무 중심 교육", text: "산업 현장에서 바로 쓰는 기술을 익히는 전문대학으로, 실습과 프로젝트 수업을 중시합니다." },
  { title: "공학 계열의 전통", text: "1965년 개교 이후 오랫동안 공학 분야 기술 인재를 길러 왔습니다." },
];

const fields = [
  "기계 · 로봇",
  "전기 · 전자",
  "컴퓨터 · 소프트웨어",
  "화공 · 생명",
  "건축 · 디자인",
  "경영 · 사회",
];

export default function Home() {
  const [background, setBackground] = useState(backgrounds[0]);
  const [textColor, setTextColor] = useState(textColors[1]);

  return (
    <div
      className={`flex min-h-screen flex-1 flex-col items-center gap-6 px-6 py-10 font-sans transition-colors duration-300 ${background.className}`}
    >
      <div className="flex flex-col items-center gap-3">
        <ColorPicker label="배경색" options={backgrounds} selected={background} onSelect={setBackground} />
        <ColorPicker label="글자색" options={textColors} selected={textColor} onSelect={setTextColor} />
      </div>

      <main className="w-full max-w-3xl rounded-3xl border border-gray-100 bg-white p-8 shadow-[0_20px_60px_rgba(0,0,0,0.06)] sm:p-12">
        <Link
          href="/signup"
          title="회원가입"
          className={`inline-block rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-xs font-bold tracking-[0.2em] transition-all hover:border-gray-400 hover:bg-gray-100 ${textColor.main}`}
        >
          DONGYANG MIRAE UNIVERSITY
        </Link>

        <h1 className={`mt-6 text-4xl font-black leading-tight tracking-tight sm:text-5xl ${textColor.main}`}>
          동양미래대학교
        </h1>
        <p className={`mt-4 text-base font-bold leading-8 sm:text-lg ${textColor.main}`}>
          서울 구로구에 있는 실무 중심의 전문대학입니다. 공학을 중심으로 여러 분야에서
          현장에 강한 인재를 길러 냅니다.
        </p>

        <section className="mt-10 grid gap-4 sm:grid-cols-3">
          {highlights.map((item) => (
            <div key={item.title} className="rounded-2xl border border-gray-100 bg-gray-50 p-5">
              <h2 className={`text-lg font-black ${textColor.strong}`}>{item.title}</h2>
              <p className={`mt-2 text-sm leading-6 ${textColor.main}`}>{item.text}</p>
            </div>
          ))}
        </section>

        <section className="mt-10">
          <h2 className={`text-2xl font-black ${textColor.strong}`}>주요 계열</h2>
          <ul className="mt-4 flex flex-wrap gap-2">
            {fields.map((field) => (
              <li
                key={field}
                className={`rounded-full border border-gray-200 px-4 py-2 text-sm font-bold ${textColor.main}`}
              >
                {field}
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-10">
          <h2 className={`text-2xl font-black ${textColor.strong}`}>오시는 길</h2>
          <p className={`mt-3 leading-7 ${textColor.main}`}>
            서울특별시 구로구 경인로 445
            <br />
            지하철 1호선 구일역에서 걸어서 갈 수 있습니다.
          </p>
        </section>

        <div className="mt-10 flex flex-col gap-4 sm:flex-row">
          <a
            className="flex h-12 items-center justify-center rounded-full bg-gray-900 px-6 text-sm font-bold text-white transition-all hover:bg-gray-700"
            href="https://www.dongyang.ac.kr"
            target="_blank"
            rel="noopener noreferrer"
          >
            공식 홈페이지 바로가기
          </a>
        </div>
      </main>
    </div>
  );
}
