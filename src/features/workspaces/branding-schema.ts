import { z } from "zod";

export const paymentDetailsSchema = z.object({
  instapayHandle: z.string().trim().max(160).optional().default(""),
  walletNumber: z.string().trim().max(40).optional().default(""),
  bankName: z.string().trim().max(80).optional().default(""),
  bankAccountOrIban: z.string().trim().max(80).optional().default(""),
  paymentNote: z.string().trim().max(300).optional().default(""),
});

export const updateWorkspaceBrandingSchema = z.object({
  workspaceId: z.string().min(1),
  businessName: z.string().trim().max(120).optional(),
  logoUrl: z.string().trim().max(500).optional(),
  taxId: z.string().trim().max(60).optional(),
  businessPhone: z.string().trim().max(30).optional(),
  businessAddress: z.string().trim().max(240).optional(),
  paymentDetails: paymentDetailsSchema.optional(),
});

export type UpdateWorkspaceBrandingInput = z.infer<typeof updateWorkspaceBrandingSchema>;
