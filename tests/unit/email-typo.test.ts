import { describe, expect, it } from "vitest";
import { betterEmail, mailDomain } from "@/lib/email-typo";

describe("a slip in an email address", () => {
  it("finds what they meant", () => {
    for (const [typed, meant] of [
      ["hana@gmial.com", "hana@gmail.com"],
      ["Hana.Lee+x@GMAIL.CON", "Hana.Lee+x@gmail.com"],
      ["hana@gmai.com", "hana@gmail.com"],
      ["hana@gmail.co", "hana@gmail.com"],
      ["hana@gmail.cmo", "hana@gmail.com"],
      ["hana@gmailcom", "hana@gmail.com"],
      ["hana@gmail", "hana@gmail.com"],
      ["hana@gmail.comm", "hana@gmail.com"],
      ["hana@hotmial.com", "hana@hotmail.com"],
      ["hana@hotmial.ca", "hana@hotmail.ca"],
      ["hana@outlok.com", "hana@outlook.com"],
      ["hana@yaho.ca", "hana@yahoo.ca"],
      ["hana@iclod.com", "hana@icloud.com"],
      ["hana@eastlnk.ca", "hana@eastlink.ca"],
    ])
      expect(betterEmail(typed), typed).toBe(meant);
  });
  it("leaves real ones alone", () => {
    for (const a of ["hana@gmail.com", "hana@mail.com", "hana@ymail.com", "hana@yahoo.co.uk", "hana@yahoo.fr", "hana@me.com", "hana@harbour-roofing.ca", "hana@gmx.com", "hana@hotmail.co.uk", "hana@ali.com", "hana@shawroofing.ca", "hana@gmailroofing.com", "", null, "hana", "a@b", "two@at@gmial.com"]) expect(betterEmail(a), String(a)).toBeNull();
  });
  it("only looks up names that can exist", () => {
    expect(mailDomain("Hana@Harbour-Roofing.CA")).toBe("harbour-roofing.ca");
    for (const a of ["hana", "a@localhost", "a@x.test", "a@printer.local", "a@10.0.0.1", "a@-x.com", "a@x_y.com", "a@metadata.google.internal", "a@example", "a@example.com"]) expect(mailDomain(a), a).toBeNull();
  });
});
