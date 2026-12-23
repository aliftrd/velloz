import { useId } from "react";

export type PingoVariant =
  | "emblem"
  | "happy"
  | "inspect"
  | "vault"
  | "sending"
  | "celebrate"
  | "mock"
  | "import";

interface PingoMascotProps {
  variant?: PingoVariant;
  size?: number;
  className?: string;
  label?: string;
}

/**
 * Pingo — Velloz's pure-SVG vector penguin mascot wearing a cozy golden-yellow knit scarf.
 * Designed with soft 3D radial shading, crisp head tufts, glossy eyes, rosy cheeks,
 * orange beak, and knit-ribbed scarf with fringe tassels. Zero raster assets.
 */
export function PingoMascot({
  variant = "happy",
  size = 40,
  className = "",
  label = "Pingo penguin mascot",
}: PingoMascotProps) {
  const uid = useId().replace(/:/g, "");
  const bodyGrad = `pg-body-${uid}`;
  const bellyGrad = `pg-belly-${uid}`;
  const scarfGrad = `pg-scarf-${uid}`;
  const scarfTailGrad = `pg-tail-${uid}`;
  const beakGrad = `pg-beak-${uid}`;
  const cheekGrad = `pg-cheek-${uid}`;
  const bgGrad = `pg-bg-${uid}`;

  const bgColors: Record<PingoVariant, [string, string]> = {
    emblem: ["#EBF5FF", "#D6EBFF"],
    happy: ["#F4F9FF", "#E3F1FF"],
    inspect: ["#EFF6FF", "#DBEAFE"],
    vault: ["#FFFBEB", "#FEF3C7"],
    sending: ["#ECFDF5", "#D1FAE5"],
    celebrate: ["#EBF5FF", "#CBE6FF"],
    mock: ["#F3EEFF", "#E9DFFF"],
    import: ["#FFF4E8", "#FFE6CC"],
  };
  const [bgStart, bgEnd] = bgColors[variant];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={label}
      className={className}
    >
      <defs>
        <linearGradient id={bgGrad} x1="0" y1="0" x2="120" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={bgStart} />
          <stop offset="100%" stopColor={bgEnd} />
        </linearGradient>
        <radialGradient id={bodyGrad} cx="42%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#4F637F" />
          <stop offset="55%" stopColor="#2E3A4B" />
          <stop offset="100%" stopColor="#1E2736" />
        </radialGradient>
        <radialGradient id={bellyGrad} cx="45%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="78%" stopColor="#F4F7FB" />
          <stop offset="100%" stopColor="#DCE6F2" />
        </radialGradient>
        <linearGradient id={scarfGrad} x1="24" y1="62" x2="96" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FCD34D" />
          <stop offset="52%" stopColor="#F8C246" />
          <stop offset="100%" stopColor="#E5A229" />
        </linearGradient>
        <linearGradient id={scarfTailGrad} x1="68" y1="74" x2="84" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F8C246" />
          <stop offset="100%" stopColor="#E09A20" />
        </linearGradient>
        <linearGradient id={beakGrad} x1="52" y1="45" x2="66" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFB85C" />
          <stop offset="60%" stopColor="#FF9B42" />
          <stop offset="100%" stopColor="#E0761B" />
        </linearGradient>
        <radialGradient id={cheekGrad} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FDA4AF" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#FDA4AF" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Soft airy backdrop */}
      <rect width="120" height="120" rx="26" fill={`url(#${bgGrad})`} />

      {/* Subtle sparkle accents for celebrate / sending */}
      {(variant === "celebrate" || variant === "sending") && (
        <g opacity="0.9">
          <path
            d="M19 24 L21 19 L23 24 L28 26 L23 28 L21 33 L19 28 L14 26 Z"
            fill="#2589FF"
          />
          <circle cx="101" cy="24" r="3" fill="#F8C246" />
          <circle cx="105" cy="34" r="2" fill="#22C58B" />
        </g>
      )}

      {/* Left waving flipper */}
      <path
        d={
          variant === "celebrate"
            ? "M31 74 C15 62 9 43 16 36 C22 31 33 44 41 60 Z"
            : "M31 76 C16 68 9 53 15 47 C21 42 32 54 40 66 Z"
        }
        fill={`url(#${bodyGrad})`}
      />

      {/* Right flipper */}
      <path
        d={
          variant === "celebrate"
            ? "M88 74 C104 62 110 43 103 36 C97 31 86 44 79 60 Z"
            : "M87 74 C99 78 110 91 105 97 C100 102 87 95 79 84 Z"
        }
        fill={`url(#${bodyGrad})`}
      />

      {/* Little tail peek on bottom right */}
      <path d="M84 103 C92 103 97 109 92 114 C88 117 82 114 80 110 Z" fill="#253142" />

      {/* Head tufts */}
      <path
        d="M57 17 C55 11 59 7 63 11 C65 13 66 16 66 18 Z"
        fill="#2E3A4B"
      />
      <path
        d="M64 17 C65 10 70 8 73 14 C74 16 74 18 72 20 Z"
        fill="#394960"
      />

      {/* Main chubby penguin body */}
      <path
        d="M26 84 C26 42 38 16 61 16 C84 16 95 42 95 84 C95 105 84 118 61 118 C38 118 26 105 26 84 Z"
        fill={`url(#${bodyGrad})`}
      />

      {/* White belly */}
      <ellipse cx="59" cy="95" rx="25" ry="24" fill={`url(#${bellyGrad})`} />

      {/* White heart-shaped face mask */}
      <path
        d="M32 51 C32 34 42 26 51 29 C56 31 59 37 60 41 C62 36 66 30 72 29 C82 28 89 37 89 52 C89 65 76 72 60 72 C44 72 32 64 32 51 Z"
        fill={`url(#${bellyGrad})`}
      />

      {/* Soft rosy cheeks */}
      <ellipse cx="40" cy="56" rx="7.5" ry="5" fill={`url(#${cheekGrad})`} />
      <ellipse cx="79" cy="57" rx="7.5" ry="5" fill={`url(#${cheekGrad})`} />

      {/* Left eye */}
      <g>
        <circle cx="46.5" cy="46.5" r="6.2" fill="#182232" />
        <circle cx="46.5" cy="47.8" r="4.2" fill="#2B4060" opacity="0.45" />
        <circle cx="44.3" cy="44" r="2.1" fill="#FFFFFF" />
        <circle cx="48.5" cy="48.8" r="0.9" fill="#FFFFFF" opacity="0.8" />
      </g>

      {/* Right eye */}
      <g>
        <circle cx="72.5" cy="47" r="6.2" fill="#182232" />
        <circle cx="72.5" cy="48.3" r="4.2" fill="#2B4060" opacity="0.45" />
        <circle cx="70.3" cy="44.5" r="2.1" fill="#FFFFFF" />
        <circle cx="74.5" cy="49.3" r="0.9" fill="#FFFFFF" opacity="0.8" />
      </g>

      {/* Happy open orange beak */}
      <g>
        {/* Lower open beak */}
        <path
          d="M50.5 52.5 Q59.5 67 68.5 53 Z"
          fill="#D96B16"
          stroke="#C25D12"
          strokeWidth="0.8"
          strokeLinejoin="round"
        />
        {/* Inner mouth + cute tongue */}
        <path d="M53 53.5 Q59.5 63.5 66 53.8 Z" fill="#6B2219" />
        <ellipse cx="59.5" cy="58.2" rx="4.2" ry="2.2" fill="#E86A6A" />
        {/* Upper beak */}
        <path
          d="M49.5 52.5 C53 45.5 65.5 45.5 69.5 53 C64 56 54.5 56 49.5 52.5 Z"
          fill={`url(#${beakGrad})`}
        />
        <ellipse cx="57" cy="49.5" rx="3.2" ry="1.3" fill="#FFD699" opacity="0.65" />
      </g>

      {/* Cozy golden-yellow knit scarf */}
      <g>
        {/* Hanging scarf tail */}
        <path
          d="M66 76 L81 74 L86 98 C86 101 83 103 80 103 L71 104 C68 104 66 102 66 99 Z"
          fill={`url(#${scarfTailGrad})`}
          stroke="#D48F1A"
          strokeWidth="0.9"
        />
        {/* Knit ribs on tail */}
        <path d="M68 83 Q75 81 82 82" stroke="#D48F1A" strokeWidth="1.2" strokeLinecap="round" opacity="0.55" />
        <path d="M68 90 Q76 88 83 89" stroke="#D48F1A" strokeWidth="1.2" strokeLinecap="round" opacity="0.55" />
        <path d="M69 96 Q76 95 84 96" stroke="#D48F1A" strokeWidth="1.2" strokeLinecap="round" opacity="0.55" />

        {/* Scarf fringe tassels */}
        {[70, 73.5, 77, 80.5, 84].map((x, idx) => (
          <line
            key={x}
            x1={x}
            y1={102}
            x2={x + (idx > 2 ? 1.4 : 0.4)}
            y2={109}
            stroke="#F5B42A"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        ))}

        {/* Main neck wrap */}
        <path
          d="M27 65 C36 74 84 74 94 64 C97 69 96 77 92 80 C77 88 41 88 28 79 C24 76 24 69 27 65 Z"
          fill={`url(#${scarfGrad})`}
          stroke="#D48F1A"
          strokeWidth="0.9"
        />

        {/* Knit texture stitches across neck wrap */}
        <path
          d="M33 72 C48 79 73 79 88 71"
          stroke="#D48F1A"
          strokeWidth="1.2"
          strokeDasharray="3 3"
          strokeLinecap="round"
          opacity="0.55"
        />
        <path
          d="M33 77 C48 84 73 84 88 76"
          stroke="#FFF3C4"
          strokeWidth="1.1"
          strokeDasharray="3 4"
          strokeLinecap="round"
          opacity="0.6"
        />

        {/* Scarf knot fold */}
        <rect
          x="63"
          y="69"
          width="17"
          height="14"
          rx="5"
          fill="#F9C74F"
          stroke="#D48F1A"
          strokeWidth="0.9"
        />
        <path d="M68 72 V80 M74 72 V80" stroke="#D48F1A" strokeWidth="1.1" opacity="0.45" strokeLinecap="round" />
      </g>

      {/* Tiny contextual badge for inspect/vault/mock/import */}
      {variant === "vault" && (
        <g transform="translate(88, 86)">
          <circle cx="11" cy="11" r="11" fill="#FFFBEB" stroke="#F59E0B" strokeWidth="1.5" />
          <rect x="7" y="10.5" width="8" height="6.5" rx="1.5" fill="#B45309" />
          <path d="M8.5 10.5 V8.5 C8.5 7 13.5 7 13.5 8.5 V10.5" stroke="#B45309" strokeWidth="1.6" fill="none" />
        </g>
      )}
      {variant === "inspect" && (
        <g transform="translate(88, 86)">
          <circle cx="11" cy="11" r="11" fill="#EBF5FF" stroke="#2589FF" strokeWidth="1.5" />
          <circle cx="10" cy="10" r="3.6" stroke="#156CD6" strokeWidth="1.8" fill="none" />
          <line x1="12.8" y1="12.8" x2="15.8" y2="15.8" stroke="#156CD6" strokeWidth="1.8" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}
