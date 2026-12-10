/**
 * Papá Noel en su trineo con dos renos (dibujo propio en SVG, sin imágenes).
 * Lo hace cruzar la pantalla ThemeParade (theme-parade.tsx).
 */
export function SantaSleigh() {
  return (
    <svg
      viewBox="0 0 250 92"
      className="h-auto w-[130px] drop-shadow-[0_4px_6px_rgb(0_0_0/0.25)] md:w-[210px]"
    >
      <defs>
        <g id="hd-reno">
          <path d="M-17 -2l-6 -3 2 6z" fill="#f5f5f4" />
          <path
            d="M-12 6L-20 12L-24 11M-7 7L-4 16M8 6L14 14L18 13M13 5L22 9"
            stroke="#6b4423"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <ellipse cx="0" cy="0" rx="17" ry="8.5" fill="#8b5a2b" />
          <ellipse
            cx="0"
            cy="3"
            rx="11"
            ry="3.5"
            fill="#a87447"
            opacity="0.6"
          />
          <path
            d="M10 -4L18 -16Q20 -19 24 -18L30 -15Q32 -13 29 -11L22 -10L16 2Z"
            fill="#8b5a2b"
          />
          <path d="M19 -18l-5 -3 3 5z" fill="#6b4423" />
          <path
            d="M21 -19L19 -27M20 -24L16 -27M23 -19L25 -28M24.5 -24L28 -27"
            stroke="#5b3a1a"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <circle cx="24" cy="-15" r="1" fill="#1f1f1f" />
          <path
            d="M12 -6Q16 0 14 4"
            stroke="#c81e1e"
            strokeWidth="2.5"
            fill="none"
          />
          <circle cx="14" cy="4.5" r="1.7" fill="#eab308" />
        </g>
      </defs>

      {/* Estela de brillos */}
      <g fill="#facc15">
        <circle cx="4" cy="60" r="1.6" opacity="0.5" />
        <circle cx="10" cy="52" r="1.2" opacity="0.7" />
        <circle cx="0" cy="48" r="1" opacity="0.4" />
      </g>

      {/* Riendas */}
      <path
        d="M88 38Q112 46 134 52M88 38Q142 42 190 46"
        stroke="#7c2d12"
        strokeWidth="1.2"
        fill="none"
      />

      {/* Bolsa con regalos */}
      <rect x="17" y="21" width="10" height="10" rx="1" fill="#16a34a" />
      <path d="M22 21v10M17 26h10" stroke="#fde047" strokeWidth="1.4" />
      <rect x="28" y="16" width="9" height="12" rx="1" fill="#2563eb" />
      <path d="M32.5 16v12" stroke="#f87171" strokeWidth="1.4" />
      <ellipse cx="27" cy="38" rx="16" ry="12" fill="#7c4a1e" />

      {/* Papá Noel */}
      <ellipse cx="60" cy="40" rx="12" ry="13" fill="#dc2626" />
      <rect x="48" y="42" width="24" height="4" fill="#1f1f1f" />
      <rect
        x="57.5"
        y="41.5"
        width="5"
        height="5"
        rx="0.8"
        fill="none"
        stroke="#eab308"
        strokeWidth="1.2"
      />
      <path
        d="M66 36Q78 33 86 37"
        stroke="#dc2626"
        strokeWidth="6"
        strokeLinecap="round"
        fill="none"
      />
      <circle cx="88" cy="38" r="3.3" fill="#1f1f1f" />
      <circle cx="62" cy="22" r="7.5" fill="#f8d1b0" />
      <path
        d="M54 23Q55 37 62 37Q69 37 70 23Q66 27 62 27Q58 27 54 23Z"
        fill="#ffffff"
      />
      <path
        d="M58 27.5Q62 30 66 27.5"
        stroke="#e5e7eb"
        strokeWidth="1"
        fill="none"
      />
      <circle cx="64.5" cy="20.5" r="0.95" fill="#2b2b2b" />
      <circle cx="67.5" cy="23" r="1.5" fill="#f4a68a" />
      <path d="M54 18Q56 6 66 5Q75 5 79 13L71 17Z" fill="#dc2626" />
      <rect x="53" y="15.5" width="19" height="5" rx="2.5" fill="#ffffff" />
      <circle cx="80" cy="14" r="3.2" fill="#ffffff" />

      {/* Trineo */}
      <path
        d="M12 46H80Q98 46 100 60Q101 70 90 70H24Q13 70 12 60Z"
        fill="#b91c1c"
      />
      <path d="M14 56H96" stroke="#f5c542" strokeWidth="2.5" />
      <path d="M30 70V82M78 70V82" stroke="#d4a017" strokeWidth="3" />
      <path
        d="M6 76Q3 84 13 84H94Q106 84 108 72"
        stroke="#d4a017"
        strokeWidth="3.5"
        strokeLinecap="round"
        fill="none"
      />

      {/* Renos (el de adelante, con la nariz roja) */}
      <use href="#hd-reno" transform="translate(146 54)" />
      <use href="#hd-reno" transform="translate(202 48)" />
      <circle cx="232" cy="35" r="4.5" fill="#ef4444" opacity="0.35" />
      <circle cx="232" cy="35" r="2.4" fill="#ef4444" />
    </svg>
  );
}
