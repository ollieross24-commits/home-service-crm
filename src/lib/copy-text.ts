import { toast } from "sonner";

/** Copies something and says so. When the browser won't, the text is shown so it can still be used. */
export const copyText = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => toast.success(`${what} copied`), () => toast.error(`Couldn't copy it. Here it is: ${text}`));
