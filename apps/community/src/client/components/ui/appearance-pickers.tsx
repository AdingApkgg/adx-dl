import { buttonVariants } from "@cloudflare/kumo/components/button";
import { Toggle } from "@cloudflare/kumo/primitives/toggle";
import { ACCENT_COLORS, type AccentColor, type ThemePreference, useTheme } from "@astrodx/ui/theme";

import { MOTION_MODES, type MotionMode, useMotionPreference } from "../motion-preference";

const themeOptions = ["system", "light", "dark"] as const;
const toggleClassName = `${buttonVariants({ variant: "secondary" })} community-appearance-toggle`;

export function ThemePicker({ labels }: { labels: Record<ThemePreference, string> }) {
  const { theme, setTheme } = useTheme();
  return <div className="flex flex-wrap gap-2">
    {themeOptions.map(option => <Toggle key={option} type="button" className={toggleClassName}
      pressed={theme === option} onPressedChange={() => setTheme(option)}>{labels[option]}</Toggle>)}
  </div>;
}

export function AccentPicker({ labels }: { labels: Record<AccentColor, string> }) {
  const { accent, setAccent } = useTheme();
  return <div className="flex flex-wrap gap-2">
    {ACCENT_COLORS.map(color => <Toggle key={color} type="button" className={toggleClassName}
      pressed={accent === color} onPressedChange={() => setAccent(color)}>
      <span aria-hidden="true" className="community-accent-swatch" data-swatch={color} />{labels[color]}
    </Toggle>)}
  </div>;
}

export function MotionPicker({ labels }: { labels: { modes: Record<MotionMode, string>; hints: Record<MotionMode, string> } }) {
  const { mode, setMode } = useMotionPreference();
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      {MOTION_MODES.map(option => <Toggle key={option} type="button" className={toggleClassName}
        pressed={mode === option} onPressedChange={() => setMode(option)}>{labels.modes[option]}</Toggle>)}
    </div>
    <p className="text-base text-muted-foreground">{labels.hints[mode]}</p>
  </div>;
}
