import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { Textarea } from "@/client/components/ui/textarea";
import { useId } from "react";

import { m } from "@/paraglide/messages.js";
import { BIO_MAX, bioLength, normalizeBio } from "@/shared/bio";

export type ProfileFieldsProps = {
  name: string;
  bio: string;
  onNameChange(name: string): void;
  onBioChange(bio: string): void;
};

// 昵称和简介两个输入框，个人资料页和首次登录引导页共用（spec 第 10.5 节的规则在 src/shared）。
// 昵称和简介都不设 maxLength：浏览器按 UTF-16 码元数，表情会被算成两个，而规则按码点数。设了会挡住合法的昵称，
// 预填的第三方昵称（按码点截到 24 个，最多 48 个码元）一改也会被浏览器判为超长。简介的字数按码点在旁边显示；
// 两个字段超了都在提交时再提示。
export function ProfileFields({ name, bio, onNameChange, onBioChange }: ProfileFieldsProps) {
  const count = bioLength(normalizeBio(bio));
  const nameId = useId();
  const bioId = useId();
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label id={`${nameId}-label`} htmlFor={nameId}>{m.profile_nickname()}</Label>
        <Input
          id={nameId}
          aria-labelledby={`${nameId}-label`}
          aria-describedby={`${nameId}-help`}
          name="nickname"
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          required
          autoComplete="nickname"
        />
        <p id={`${nameId}-help`} className="text-base text-muted-foreground">{m.profile_nickname_hint()}</p>
      </div>
      <div className="space-y-2">
        <Label id={`${bioId}-label`} htmlFor={bioId}>{m.profile_bio()}</Label>
        <Textarea id={bioId} aria-labelledby={`${bioId}-label`} aria-describedby={`${bioId}-help ${bioId}-count`} name="bio" value={bio} onChange={(event) => onBioChange(event.target.value)} rows={5} />
        <p className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-base text-muted-foreground">
          <span id={`${bioId}-help`}>{m.profile_bio_hint()}</span> <span id={`${bioId}-count`} aria-live="polite">{m.profile_bio_count({ count, max: BIO_MAX })}</span>
        </p>
      </div>
    </div>
  );
}
