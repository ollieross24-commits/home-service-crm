"use client";
import { useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { copyText } from "@/lib/copy-text";
import { cleanSource } from "@/lib/page-numbers";

/** The page's link with a name on it, so visits from one flyer or one ad can be told apart. */
export function SourceLink({ link }: { link: string }) {
  const [name, setName] = useState("");
  const source = cleanSource(name);
  return (
    <form
      className="border-t border-border px-5 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (source) void copyText(`${link}?utm_source=${encodeURIComponent(source)}`, "Link");
      }}
    >
      <Field label="Make a link you can recognize" htmlFor="src-name" hint="Say where you'll put it. Visits through that link show here under this name.">
        <div className="flex gap-2">
          <Input id="src-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Spring flyer" className="min-w-0 flex-1" />
          <Button type="submit" variant="secondary" disabled={!source}>
            <Copy /> Copy link
          </Button>
        </div>
      </Field>
    </form>
  );
}
