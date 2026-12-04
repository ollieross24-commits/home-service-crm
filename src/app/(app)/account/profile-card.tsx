"use client";
import { useRef, useState, useTransition } from "react";
import { Camera } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextAreaField, TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { toSmallImage } from "@/lib/small-image";
import { saveProfileAction, setPhotoAction } from "./profile-actions";

type Profile = { title: string | null; bio: string | null; yearsExperience: number | null; photoUrl: string | null };

/** What customers see about the person coming to their home: a photo, what they do, and a little about them. */
export function ProfileCard({ name, profile, userId }: { name: string; profile: Profile; userId?: string }) {
  const [photo, setPhoto] = useState(profile.photoUrl);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  const take = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) return toast.error("Choose a photo: JPG, PNG or WebP.");
    start(async () => {
      try {
        const data = await toSmallImage(f, 480, true);
        const r = await setPhotoAction(data, userId);
        if (r.ok) {
          setPhoto(data);
          toast.success("Photo saved");
        } else toast.error(r.message ?? "Couldn't save the photo.");
      } catch {
        toast.error("We couldn't read that photo. Try a JPG or PNG.");
      } finally {
        if (input.current) input.current.value = "";
      }
    });
  };

  return (
    <Card>
      <CardHeader title="Profile customers see" description="Shown on job pages so customers know who's booking and who's coming to their home." />
      <CardBody>
        <div className="flex flex-col gap-5 sm:flex-row">
          <div className="flex shrink-0 flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => input.current?.click()}
              aria-label={photo ? "Change your photo" : "Add your photo"}
              className="group relative size-28 overflow-hidden rounded-full border border-border bg-surface-2 active:scale-[0.97] motion-reduce:transform-none"
            >
              {photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo} alt="" className="size-full object-cover" />
              ) : (
                <span className="grid size-full place-items-center text-[32px] font-semibold text-muted-foreground">{name.slice(0, 1)}</span>
              )}
              <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-black/55 py-1 text-[11.5px] font-medium text-white">
                <Camera className="size-3.5" aria-hidden /> {pending ? "Saving…" : photo ? "Change" : "Add photo"}
              </span>
            </button>
            <input ref={input} type="file" accept="image/*" className="sr-only" onChange={(e) => take(e.target.files?.[0])} />
            {photo && (
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await setPhotoAction(null, userId);
                    if (r.ok) setPhoto(null);
                  })
                }
              >
                Remove
              </Button>
            )}
          </div>
          <ActionForm action={saveProfileAction} className="min-w-0 flex-1 space-y-3">
            <FormError />
            {userId && <input type="hidden" name="userId" value={userId} />}
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
              <TextField name="title" label="What you do" placeholder="Crew lead" defaultValue={profile.title ?? ""} maxLength={60} />
              <TextField name="yearsExperience" label="Years in the trade" inputMode="numeric" defaultValue={profile.yearsExperience ?? ""} />
            </div>
            <TextAreaField name="bio" label="About you" rows={4} maxLength={600} defaultValue={profile.bio ?? ""} placeholder="A line or two customers will read before you arrive: what you're good at, how long you've done this, something about you." />
            <div className="flex justify-end">
              <SubmitButton>Save profile</SubmitButton>
            </div>
          </ActionForm>
        </div>
      </CardBody>
    </Card>
  );
}
