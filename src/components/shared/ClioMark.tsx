import React from 'react'

interface ClioMarkProps {
  className?: string
}

/**
 * Bespoke Greco-Roman Medical Crest:
 * Fluted Ionic scroll volutes crowning a Rod of Asclepius
 * framed by dual symmetrical classical laurel branches & crimson wax jewel.
 */
export const ClioMark: React.FC<ClioMarkProps> = ({ className = 'w-10 h-10' }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Outer engraved Roman coin double rim */}
    <circle cx="32" cy="32" r="30" stroke="#C6A15B" strokeOpacity="0.48" strokeWidth="1" />
    <circle
      cx="32"
      cy="32"
      r="26.5"
      stroke="#F4EFE6"
      strokeOpacity="0.16"
      strokeWidth="0.75"
      strokeDasharray="2 2.5"
    />

    {/* Left Laurel Branch */}
    <path
      d="M20 51C13.5 45.5 10.5 38 11.5 29.5C12.2 23.5 15.2 18.2 19.5 14.5"
      stroke="#C6A15B"
      strokeWidth="1.1"
      strokeLinecap="round"
    />
    <path d="M12.5 39L8.5 36.2M11.6 32.5L7.6 30.8M13 26L9.6 24.5M15.8 20L12.8 19M15.5 44.5L12.2 42.5" stroke="#C6A15B" strokeWidth="1.15" strokeLinecap="round" />
    <path d="M13 38.5L16.5 37M12.2 32L15.8 31.2M13.6 25.8L17.2 25.6M16.2 20L19.2 20.5" stroke="#E5C88B" strokeOpacity="0.75" strokeWidth="0.95" strokeLinecap="round" />

    {/* Right Laurel Branch */}
    <path
      d="M44 51C50.5 45.5 53.5 38 52.5 29.5C51.8 23.5 48.8 18.2 44.5 14.5"
      stroke="#C6A15B"
      strokeWidth="1.1"
      strokeLinecap="round"
    />
    <path d="M51.5 39L55.5 36.2M52.4 32.5L56.4 30.8M51 26L54.4 24.5M48.2 20L51.2 19M48.5 44.5L51.8 42.5" stroke="#C6A15B" strokeWidth="1.15" strokeLinecap="round" />
    <path d="M51 38.5L47.5 37M51.8 32L48.2 31.2M50.4 25.8L46.8 25.6M47.8 20L44.8 20.5" stroke="#E5C88B" strokeOpacity="0.75" strokeWidth="0.95" strokeLinecap="round" />

    {/* Ionic Scroll Capital / Volute Crown */}
    <path
      d="M22.5 17.5C22.5 14.8 24.8 13.2 27.2 14.2C28.8 14.8 29.5 16.5 28.4 17.6C27.5 18.4 26.2 18 26.1 17"
      stroke="#F4EFE6"
      strokeWidth="1.25"
      strokeLinecap="round"
    />
    <path
      d="M41.5 17.5C41.5 14.8 39.2 13.2 36.8 14.2C35.2 14.8 34.5 16.5 35.6 17.6C36.5 18.4 37.8 18 37.9 17"
      stroke="#F4EFE6"
      strokeWidth="1.25"
      strokeLinecap="round"
    />
    <line x1="24.5" y1="13.8" x2="39.5" y2="13.8" stroke="#C6A15B" strokeWidth="1.15" />

    {/* Central Fluted Staff of Asclepius */}
    <line x1="32" y1="14" x2="32" y2="51.5" stroke="#F4EFE6" strokeWidth="1.6" strokeLinecap="round" />

    {/* Coiled Serpent (Articulated Medical Motif) */}
    <path
      d="M27.2 20.5C29.5 18.8 36.5 19.2 37.2 23.2C37.8 26.8 26.6 28.2 26.6 32.2C26.6 36.2 37.2 37.2 36.8 41.2C36.4 44.5 32.8 46.2 30 47.4"
      stroke="#E5C88B"
      strokeWidth="1.65"
      strokeLinecap="round"
    />
    {/* Serpent crest head */}
    <circle cx="26.5" cy="20.6" r="1.45" fill="#F4EFE6" />

    {/* Arterial Crimson Wax Seal Jewel at Crest Base */}
    <circle cx="32" cy="53" r="3.1" fill="#B91C3C" stroke="#E5C88B" strokeWidth="0.9" />
  </svg>
)
