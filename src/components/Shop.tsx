import type { ReactNode } from 'react';
import { Check } from 'lucide-react';

const CLOTHES = ['#F5A524', '#E4572E', '#12A594', '#C2417C', '#2563EB', '#7C4DBE'];
const MOST = 7;

/** How many of the drawn people are lit. Never none after the first one, never all before the last. */
export function litPeople(done: number, goal: number): { drawn: number; lit: number } {
  const drawn = Math.min(MOST, Math.max(goal, 0));
  if (done <= 0 || drawn === 0) return { drawn, lit: 0 };
  if (done >= goal) return { drawn, lit: drawn };
  return { drawn, lit: Math.min(drawn - 1, Math.max(1, Math.floor((done / goal) * drawn))) };
}

/** A long business name, cut after a whole word so it stays readable on the sign. */
export function signText(name: string): string {
  const words = name.trim().split(/\s+/);
  let sign = words[0];
  for (const word of words.slice(1)) {
    if (sign.length + word.length + 1 > 20) break;
    sign += ` ${word}`;
  }
  return sign.length > 24 ? `${Array.from(sign).slice(0, 22).join('')}…` : sign;
}

/** A customer outside the shop: a dark shape until they are contacted, then in colour. */
function Customer({ i, lit }: { i: number; lit: boolean }) {
  const skirt = i % 3 === 1;
  const dark = '#26437F';
  const paint = (colour: string) => ({ fill: lit ? colour : dark, transition: 'fill .5s' });
  const cloth = CLOTHES[i % CLOTHES.length];
  return (
    <g transform={`translate(${196 - i * 27} ${i % 2 ? 122 : 118}) scale(${i % 2 ? 0.94 : 1})`}>
      {skirt ? (
        <path d="M-7 18h14l5 38h-24z" style={paint(cloth)} />
      ) : (
        <path d="M-7 34h14l-1 23h-5l-1-15-1 15h-5z" style={paint('#1E2F55')} />
      )}
      <path d="M-9 20c0-5 4-7 9-7s9 2 9 7l1 18h-20z" style={paint(cloth)} />
      <circle cy="4" r="7.5" style={paint(i % 2 ? '#9A5B3C' : '#B87350')} />
      <path d={skirt ? 'M-8 4a8 8 0 0 1 16 0c0-1-4-4-8-4s-8 3-8 4zM5 2a4 4 0 1 1 5 5z' : 'M-8 4a8 8 0 0 1 16 0c-2-3-5-4-8-4s-6 1-8 4z'} style={paint('#1A1A2B')} />
      {i % 4 === 2 && <path d="M10 34h9l1 12H9zM12 34c0-5 5-5 5 0" style={paint('#FFF3D6')} />}
    </g>
  );
}

/**
 * The owner's own shop in the morning, with today's customers outside. Each one
 * lights up as they are contacted. The words next to it say the same thing.
 */
function ShopFront({ name, done, goal }: { name: string; done: number; goal: number }) {
  const { drawn, lit } = litPeople(done, goal);
  const sign = signText(name);
  return (
    <svg viewBox={drawn > 0 ? '0 0 400 190' : '216 0 184 190'} preserveAspectRatio="xMaxYMax meet" className="absolute bottom-0 right-0 h-full w-full overflow-visible" aria-hidden="true">
      {Array.from({ length: drawn }, (_, i) => <Customer key={i} i={i} lit={i < lit} />)}
      <path d="M226 36h160v144H226z" fill="#FFF1D8" />
      <path d="M220 30h172v9H220z" fill="#E7C894" />
      {/* Open doorway: a warm room with stocked shelves. */}
      <path d="M238 90h136v90H238z" fill="#5A3A1E" />
      <path d="M238 90h136v8H238z" fill="#9AA8C2" />
      <path d="M242 98h128v82H242z" fill="#FFD98A" />
      <g fill="#B97A35"><path d="M250 122h50v3h-50zM312 122h50v3h-50zM250 144h50v3h-50z" /></g>
      <g>
        <path d="M254 110h8v12h-8zM282 112h10v10h-10z" fill="#E4572E" /><path d="M265 106h6v16h-6zM330 108h7v14h-7z" fill="#12A594" />
        <path d="M273 113h7v9h-7zM318 111h9v11h-9z" fill="#2563EB" /><path d="M340 112h8v10h-8zM256 133h9v11h-9z" fill="#C2417C" />
        <path d="M351 106h7v16h-7zM268 130h7v14h-7z" fill="#F5A524" /><path d="M279 134h12v10h-12z" fill="#2563EB" />
      </g>
      <g transform="translate(334 138)">
        <path d="M-10 18c0-5 4-7 10-7s10 2 10 7v14h-20z" fill="#2563EB" /><circle cy="3" r="7.500" fill="#B87350" />
        <path d="M-8 3a8 8 0 0 1 16 0c-2-3-5-4-8-4s-6 1-8 4z" fill="#1A1A2B" />
      </g>
      <path d="M306 158h64v22h-64z" fill="#9A5B2B" /><path d="M302 154h70v5h-70z" fill="#C98545" />
      {/* Awning */}
      <path d="M228 72h156l9 18H219z" fill="#fff" />
      {[0, 1, 2, 3].map((n) => <path key={n} d={`M${228 + n * 39 + 1} 72h19.500l${(n - 1.75) * 1.1} 18h-21.750z`} fill="#E4572E" />)}
      {Array.from({ length: 8 }, (_, n) => <path key={n} d={`M${219 + n * 21.75} 90h21.750a10.875 7 0 0 1-21.750 0z`} fill={n % 2 ? '#fff' : '#E4572E'} />)}
      <rect x="230" y="43" width="152" height="26" rx="3" fill="#14213D" />
      <text
        x="306" y="61.500" textAnchor="middle" fill="#FFD166" fontWeight="700"
        fontSize={Math.min(17, 236 / Math.max(sign.length, 1))}
      >
        {sign}
      </text>
      <path d="M384 180c-9-14-7-24 1-32 8 8 10 18 1 32z" fill="#2E8B57" /><path d="M377 172h17l-2 12h-13z" fill="#C05B34" />
    </svg>
  );
}

/** Rooftops and palms far behind, wide enough for any screen. */
function Skyline() {
  const palm = (x: number, y: number) => (
    <g key={x} transform={`translate(${x} ${y})`}>
      <path d="M-2 0c3 20 3 40 0 70h5c3-30 2-50-1-70z" /><path d="M0 2c-9-9-20-8-26 1 9-3 17-2 26-1zM0 2c9-9 20-8 26 1-9-3-17-2-26-1zM0 2c-6-12-15-15-23-12 9 2 16 6 23 12zM0 2c6-12 15-15 23-12-9 2-16 6-23 12zM0 2c-8 1-15 8-15 17 4-8 9-13 15-17zM0 2c8 1 15 8 15 17-4-8-9-13-15-17z" />
    </g>
  );
  return (
    <svg viewBox="0 0 1600 100" preserveAspectRatio="xMidYMax slice" className="absolute inset-x-0 bottom-0 h-[84px] w-full sm:h-[120px]" aria-hidden="true">
      <path fill="#DCEBFF" opacity=".45" d="M0 60h34V44h30v10h26V34h36v18h30V26h28v32h34V40h42v14h24V30h30v26h40V42h28v12h34V22h30v34h36V38h34v20h26V32h38v24h30V44h32v12h28V28h34v28h40V40h30v16h26V24h32v34h38V42h34v12h26V32h36v26h30V40h28v14h38V26h30v30h34V44h32v12h30V34h34v22h28V42h36v14h30V28h32v30h36V40h30v16h34V34h28v22h36V44h34v12h28V30h32v28h26V42h36v58H0z" />
      <g fill="#2F66C4" opacity=".45">{[[60, 34], [330, 42], [560, 32], [690, 44], [722, 34], [905, 40], [1130, 32], [1390, 42], [1540, 34]].map(([x, y]) => palm(x, y))}</g>
    </svg>
  );
}

interface MorningProps {
  /** On the signboard. */
  name: string;
  done?: number;
  goal?: number;
  children?: ReactNode;
  className?: string;
  /** Where the shop stands. */
  shopClass?: string;
  evening?: boolean;
}

/** The sky, the street and the shop, with words over them. */
export function Morning({ name, done = 0, goal = 0, children, className = '', shopClass = 'inset-x-3 h-[150px]', evening = false }: MorningProps) {
  return (
    <div className={`relative isolate overflow-hidden text-white ${
      evening ? 'bg-[linear-gradient(#141B45,#3B2F73_45%,#A34E7C_70%,#F08C5A_86%,#FFD08A)]' : 'bg-[linear-gradient(#16306F,#2856BE_64%,#5F95EA_76%,#BFDBFB_88%,#FFE9C4)]'
    } ${className}`}>
      <div className="absolute inset-0 -z-10" aria-hidden="true">
        <div className="absolute inset-x-0 bottom-6 h-full"><Skyline /></div>
        <div className="absolute inset-x-0 bottom-0 h-8 bg-[#DCE5F3]" />
        <div className={`absolute bottom-5 ${shopClass}`}><ShopFront name={name} done={done} goal={goal} /></div>
      </div>
      {children}
    </div>
  );
}

/** Sign-in, enquiry form and other single-card pages. */
export function ShopPage({ name = 'Your shop', top, lang, children, below }: {
  name?: string;
  top?: ReactNode;
  lang?: string;
  children: ReactNode;
  below?: ReactNode;
}) {
  return (
    <div className="min-h-dvh pb-8">
      <header>
      <Morning name={name} className="h-60 sm:h-72" shopClass="left-1/2 w-[145px] -translate-x-1/2 h-[150px] sm:w-[184px] sm:h-[190px]">
        <div className="mx-auto max-w-6xl px-5 pt-4">{top}</div>
      </Morning>
      </header>
      <main lang={lang} className="relative -mt-5 mx-auto w-[calc(100%-1.5rem)] max-w-[27rem]">
        <div className="card p-5 sm:p-7">{children}</div>
        {below}
      </main>
    </div>
  );
}

/** Progress in words, next to the picture. */
export function DoneCount({ done, goal }: { done: number; goal: number }) {
  return (
    <p className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-base font-semibold">
      {done > 0 && <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />}
      {done} of {goal} done
    </p>
  );
}
