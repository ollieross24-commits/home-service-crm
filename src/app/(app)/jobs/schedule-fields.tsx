"use client";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { Avatar } from "@/components/ui/misc";
import { BookingWeatherPanel } from "./booking-weather";

export type Member = { userId: string; name: string; color: string | null };
export type Crew = {
  id: string;
  name: string;
  color: string;
  members: { userId: string; name: string }[];
};

export function ScheduleFields({
  value,
  onChange,
  members,
  crews,
  interval,
  weather,
}: {
  value: {
    local: string;
    duration: number;
    assigneeIds: string[];
    crewId: string | null;
  };
  onChange: (v: {
    local: string;
    duration: number;
    assigneeIds: string[];
    crewId: string | null;
  }) => void;
  members: Member[];
  crews: Crew[];
  interval: number;
  /**
   * Where the job is, to show the forecast and the best times around the jobs already booked. Leave it out to hide
   * them.
   */
  weather?: {
    addressId?: string | null;
    pin?: { lat: number | null; lng: number | null } | null;
    jobId?: string | null;
  };
}) {
  const crew = crews.find((c) => c.id === value.crewId);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Start">
          <Input
            type="datetime-local"
            step={interval * 60}
            value={value.local}
            onChange={(e) => onChange({ ...value, local: e.target.value })}
          />
        </Field>
        <Field label="Length">
          <Select
            value={String(value.duration)}
            onChange={(e) =>
              onChange({ ...value, duration: Number(e.target.value) })
            }
          >
            {Array.from({ length: 32 }, (_, i) => (i + 1) * 30).map((m) => (
              <option key={m} value={m}>
                {Math.floor(m / 60) ? `${Math.floor(m / 60)}h ` : ""}
                {m % 60 ? `${m % 60}m` : ""}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {weather && (
        <BookingWeatherPanel
          local={value.local}
          duration={value.duration}
          people={[...value.assigneeIds, ...(crew?.members.map((m) => m.userId) ?? [])]}
          addressId={weather.addressId}
          pin={weather.pin}
          jobId={weather.jobId}
          onPick={(local) => onChange({ ...value, local })}
        />
      )}
      {crews.length > 0 && (
        <Field label="Crew">
          <Select
            value={value.crewId ?? ""}
            onChange={(e) =>
              onChange({ ...value, crewId: e.target.value || null })
            }
          >
            <option value="">No crew</option>
            {crews.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} (
                {c.members.map((m) => m.name.split(" ")[0]).join(", ") ||
                  "no members"}
                )
              </option>
            ))}
          </Select>
        </Field>
      )}
      <fieldset>
        <legend className="mb-1.5 text-[13px] font-medium">
          Assign people
        </legend>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {members.map((m) => (
            <label
              key={m.userId}
              className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-[13.5px]"
            >
              <Checkbox
                checked={value.assigneeIds.includes(m.userId)}
                onCheckedChange={(v) =>
                  onChange({
                    ...value,
                    assigneeIds: v
                      ? [...value.assigneeIds, m.userId]
                      : value.assigneeIds.filter((x) => x !== m.userId),
                  })
                }
              />
              <Avatar name={m.name} color={m.color} size={22} />
              {m.name}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
