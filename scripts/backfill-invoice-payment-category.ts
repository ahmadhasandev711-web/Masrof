/**
 * Migrate legacy invoice payment transactions from `income-salary` to `income-client-payments`.
 *
 * Dry-run by default. Pass --apply to write.
 *
 * Usage:
 *   npm run backfill:invoice-payment-categories
 *   npm run backfill:invoice-payment-categories -- --apply
 */
import { connectToDatabase } from "@/lib/db/mongoose";
import { CategoryModel } from "@/models/category";
import { InvoicePaymentModel } from "@/models/invoice-payment";
import { TransactionModel } from "@/models/transaction";

async function main() {
  const apply = process.argv.includes("--apply");
  await connectToDatabase();

  const [clientPaymentsCategory, salaryCategories] = await Promise.all([
    CategoryModel.findOne({
      slug: "income-client-payments",
      kind: "income",
      isArchived: false,
    }).lean(),
    CategoryModel.find({
      slug: "income-salary",
      kind: "income",
    })
      .select("_id")
      .lean(),
  ]);

  if (!clientPaymentsCategory) {
    throw new Error("Target category 'income-client-payments' was not found. Run seed:categories first.");
  }

  const salaryCategoryIds = salaryCategories.map((c) => c._id);
  if (salaryCategoryIds.length === 0) {
    console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", scanned: 0, wouldUpdate: 0, updated: 0 }, null, 2));
    return;
  }

  const paymentDocs = await InvoicePaymentModel.find({
    isArchived: false,
    transactionId: { $ne: null },
  })
    .select("transactionId")
    .lean();

  const transactionIds = paymentDocs
    .map((doc) => doc.transactionId)
    .filter((id): id is NonNullable<typeof id> => Boolean(id));

  const filter = {
    _id: { $in: transactionIds },
    type: "income" as const,
    categoryId: { $in: salaryCategoryIds },
  };

  const scanned = transactionIds.length;
  const wouldUpdate = transactionIds.length > 0 ? await TransactionModel.countDocuments(filter) : 0;

  let updated = 0;
  if (apply && wouldUpdate > 0) {
    const res = await TransactionModel.updateMany(filter, {
      $set: { categoryId: clientPaymentsCategory._id },
    });
    updated = res.modifiedCount;
  }

  console.log(
    JSON.stringify(
      {
        mode: apply ? "apply" : "dry-run",
        scanned,
        wouldUpdate,
        updated,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
