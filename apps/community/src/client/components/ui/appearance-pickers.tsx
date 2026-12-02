import { ToggleButton } from "@fluentui/react-components";
import { ACCENT_COLORS, type AccentColor, type ThemePreference, useTheme } from "@astrodx/ui/theme";

import { MOTION_MODES, type MotionMode, useMotionPreference } from "../motion-preference";

const themeOptions = ["system", "light", "dark"] as const;

export function ThemePicker({ labels }: { labels: Record<ThemePreference, string> }) {
  const { theme, setTheme } = useTheme();
  return <div className="flex flex-wrap gap-2">
    {themeOptions.map(option => <ToggleButton key={option} checked={theme === option}
      onClick={() => setTheme(option)}>{labels[option]}</ToggleButton>)}
  </div>;
}

export function AccentPicker({ labels }: { labels: Record<AccentColor, string> }) {
  const { accent, setAccent } = useTheme();
  return <div className="flex flex-wrap gap-2">
    {ACCENT_COLORS.map(color => <ToggleButton key={color} checked={accent === color}
      icon={<span aria-hidden="true" className="community-accent-swatch" data-swatch={color} />}
      onClick={() => setAccent(color)}>{labels[color]}</ToggleButton>)}
  </div>;
}

export function MotionPicker({ labels }: { labels: { modes: Record<MotionMode, string>; hints: Record<MotionMode, string> } }) {
  const { mode, setMode } = useMotionPreference();
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      {MOTION_MODES.map(option => <ToggleButton key={option} checked={mode === option}
        onClick={() => setMode(option)}>{labels.modes[option]}</ToggleButton>)}
    </div>
    <p className="text-sm text-muted-foreground">{labels.hints[mode]}</p>
  </div>;
}
