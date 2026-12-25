"use client";
import { useState } from "react";
import { Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { changePicture, emailPictureText, emailPictures, type EmailPicture } from "@/lib/email-pictures";
import { buttonText } from "@/lib/outbound-messages";
import type { Extras } from "./message-fields";
import { Thumb } from "./pages/pictures/thumb";

/** The booking pages, courses and trigger links a message can lead to, as choices. */
export function LinkOptions({ extras }: { extras: Extras }) {
  return (
    <>
      {extras.books.length > 0 && (
        <optgroup label="Booking pages">
          {extras.books.map((b) => (
            <option key={b.key} value={`book.${b.key}`}>
              {b.name}
            </option>
          ))}
        </optgroup>
      )}
      {extras.courses.length > 0 && (
        <optgroup label="Courses, as their own link">
          {extras.courses.map((c) => (
            <option key={c.key} value={`course.${c.key}`}>
              {c.name}
            </option>
          ))}
        </optgroup>
      )}
      {extras.links.length > 0 && (
        <optgroup label="Trigger links">
          {extras.links.map((l) => (
            <option key={l.key} value={`link.${l.key}`}>
              {l.name}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
}

const NOWHERE = "none";
const DETAIL = /^\{\{\s*([a-z0-9_.]+)\s*\}\}$/i;

/** Where a button or a picture leads. `to` is what's written in the message, and undefined while the address isn't whole. */
function useTarget(first: string, was: string | null = null) {
  const key = was ? DETAIL.exec(was)?.[1].toLowerCase() : null;
  const [pick, setPick] = useState(was ? (key ?? "web") : first);
  const [url, setUrl] = useState(was && !key ? was : "");
  const full = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
  const web = URL.canParse(full) && new URL(full).hostname.includes(".") ? new URL(full).href : undefined;
  const to: string | null | undefined = pick === NOWHERE ? null : pick === "web" ? web : `{{${pick}}}`;
  return { pick, setPick, url, setUrl, to };
}

function TargetSelect({ id, target, extras, nowhere }: { id: string; target: ReturnType<typeof useTarget>; extras: Extras; nowhere?: string }) {
  const known = ["web", NOWHERE, "website_report", "payment_link", "proposal_link", "portal_link", ...extras.books.map((b) => `book.${b.key}`), ...extras.courses.map((c) => `course.${c.key}`), ...extras.links.map((l) => `link.${l.key}`)];
  return (
    <Select id={id} value={target.pick} onChange={(e) => target.setPick(e.target.value)}>
      {nowhere && <option value={NOWHERE}>{nowhere}</option>}
      <option value="web">A web address</option>
      <option value="website_report">Their website report</option>
      <option value="payment_link">What you asked them to pay</option>
      <option value="proposal_link">Their proposal</option>
      <option value="portal_link">Their client page</option>
      <LinkOptions extras={extras} />
      {!known.includes(target.pick) && <option value={target.pick}>{`{{${target.pick}}}`}</option>}
    </Select>
  );
}

function TargetUrl({ id, target, onEnter }: { id: string; target: ReturnType<typeof useTarget>; onEnter: () => void }) {
  if (target.pick !== "web") return null;
  return (
    <Field label="Web address" htmlFor={id}>
      <Input id={id} inputMode="url" value={target.url} onChange={(e) => target.setUrl(e.target.value)} placeholder="yoursite.com/offer" maxLength={1000} onKeyDown={(e) => enter(e, onEnter)} />
    </Field>
  );
}

/** The message's own form must not send when someone presses Enter here. */
function enter(e: React.KeyboardEvent, then: () => void) {
  if (e.key !== "Enter") return;
  e.preventDefault();
  then();
}

/** Words and where they lead. Written into the message as [words](address), on a line of its own. */
export function ButtonMaker({ id, extras, onAdd, onClose }: { id: string; extras: Extras; onAdd: (text: string) => void; onClose: () => void }) {
  const [words, setWords] = useState("");
  const target = useTarget(extras.books[0] ? `book.${extras.books[0].key}` : "web");
  const ready = !!words.trim() && !!target.to;
  const add = () => ready && onAdd(buttonText(words, target.to!));
  return (
    <div role="group" aria-label="Add a button" className="space-y-3 rounded-lg bg-surface-2 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Words on it" htmlFor={`${id}-bw`}>
          <Input id={`${id}-bw`} autoFocus value={words} onChange={(e) => setWords(e.target.value)} placeholder="Book a call" maxLength={60} onKeyDown={(e) => enter(e, add)} />
        </Field>
        <Field label="Where it goes" htmlFor={`${id}-bt`}>
          <TargetSelect id={`${id}-bt`} target={target} extras={extras} />
        </Field>
      </div>
      <TargetUrl id={`${id}-bu`} target={target} onEnter={add} />
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="secondary" disabled={!ready} onClick={add}>
          Add it
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** What a picture shows and what a tap on it opens. For a new one, and for one that's in the message already. */
export function PictureMaker({ id, picture, extras, onDone, onClose }: { id: string; picture: { id: string; alt: string; to: string | null; isNew: boolean }; extras: Extras; onDone: (text: string) => void; onClose: () => void }) {
  const [alt, setAlt] = useState(picture.alt);
  const target = useTarget(NOWHERE, picture.to);
  const ready = target.to !== undefined;
  const done = () => ready && onDone(emailPictureText(picture.id, alt, target.to!));
  return (
    <div role="group" aria-label="Picture" className="flex flex-col gap-3 rounded-lg bg-surface-2 p-3 sm:flex-row">
      <Thumb id={picture.id} className="h-auto max-h-28 w-auto max-w-full self-start rounded-md border border-border object-contain sm:max-w-32 sm:shrink-0" />
      <div className="min-w-0 flex-1 space-y-3">
        <Field label="What it shows" htmlFor={`${id}-pa`} hint="Many mail apps hide pictures at first and show these words.">
          <Input id={`${id}-pa`} autoFocus value={alt} onChange={(e) => setAlt(e.target.value)} placeholder="Your new homepage on a phone" maxLength={200} onKeyDown={(e) => enter(e, done)} />
        </Field>
        <Field label="A tap on it opens" htmlFor={`${id}-pt`}>
          <TargetSelect id={`${id}-pt`} target={target} extras={extras} nowhere="Nothing" />
        </Field>
        <TargetUrl id={`${id}-pu`} target={target} onEnter={done} />
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="secondary" disabled={!ready} onClick={done}>
            {picture.isNew ? "Add it" : "Done"}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}

/** The pictures in a message, since the box itself only shows where they go. */
export function PictureStrip({ body, onBody, onEdit }: { body: string; onBody: (body: string) => void; onEdit: (p: EmailPicture) => void }) {
  const pictures = emailPictures(body);
  if (!pictures.length) return null;
  return (
    <ul aria-label="Pictures in this message" className="flex flex-wrap gap-2">
      {pictures.map((p, i) => (
        <li key={`${p.id}${i}`} className="flex max-w-full items-center gap-2 rounded-lg border border-border p-1 pr-1.5">
          <Thumb id={p.id} className="h-10 w-14 shrink-0 rounded-md" />
          <span className="min-w-0 max-w-44 truncate text-[13px]">{p.alt || <span className="text-muted-foreground">Nothing said about it</span>}</span>
          <Button type="button" size="icon-sm" variant="ghost" aria-label={`Change the picture ${p.alt || i + 1}`} onClick={() => onEdit(p)}>
            <Pencil />
          </Button>
          <Button type="button" size="icon-sm" variant="ghost" aria-label={`Take out the picture ${p.alt || i + 1}`} onClick={() => onBody(changePicture(body, p, ""))}>
            <X />
          </Button>
        </li>
      ))}
    </ul>
  );
}
