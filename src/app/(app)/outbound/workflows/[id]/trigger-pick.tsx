import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { TRIGGER_GROUPS, TRIGGER_INFO, type Trigger, type TriggerType } from "@/lib/outbound-workflows";
import { triggerOptions, type Names } from "../words";

const OPTION_LABEL = { source: "From", form: "Form", tag: "Tag", outcome: "Result", link: "Link", booking: "Booking page", stage: "Stage", course: "Course", product: "Product", app: "App", detail: "Detail", channel: "Which", date: "Date" } as const;
type Pick = { type: TriggerType; value: string };

/** What has to happen, and what narrows it down: which form, which tag. For what starts a workflow and what a step waits for. */
export function TriggerPick({ id, label, types, t, onType, onValue, names, tags }: { id: string; label: string; types: readonly TriggerType[]; t: Pick; /** With a value to start from. */ onType: (t: Pick) => void; onValue: (value: string) => void; names: Names; tags: string[] }) {
  const { option, any } = TRIGGER_INFO[t.type];
  const options = triggerOptions(t.type as Trigger["type"], names, tags);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={label} htmlFor={`${id}-trigger`}>
        <Select id={`${id}-trigger`} value={t.type} onChange={(e) => onType({ type: e.target.value as TriggerType, value: e.target.value === "score" ? "50" : "" })}>
          {TRIGGER_GROUPS.map((g) => ({ label: g.label, types: g.types.filter((x) => types.includes(x)) })).filter((g) => g.types.length).map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.types.map((x) => (
                <option key={x} value={x}>
                  {TRIGGER_INFO[x].label}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </Field>
      {option === "score" && (
        <Field label="Score" htmlFor={`${id}-score`}>
          <Input id={`${id}-score`} inputMode="numeric" className="w-24" value={t.value} onChange={(e) => onValue(e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 5))} />
        </Field>
      )}
      {option && option !== "score" && (
        <Field label={OPTION_LABEL[option]} htmlFor={`${id}-option`}>
          <Select id={`${id}-option`} value={t.value} onChange={(e) => onValue(e.target.value)}>
            <option value="">{any}</option>
            {t.value && !options.some((o) => o.value === t.value) && <option value={t.value}>{option === "tag" ? t.value : "Deleted"}</option>}
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </div>
  );
}
