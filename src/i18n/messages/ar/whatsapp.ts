const whatsapp = {
 whatsapp: {
 recurringReminder: {
 title: "تذكير من منصة سندات ",
 workspace: "مساحة: {name}",
 expense: "مصروف: {description}",
 amount: "المبلغ: {amount}",
 dueDate: "الاستحقاق: {date}",
 },
 receivableReminder: {
 greeting: "مرحباً {name}،",
 body: "تذكير بمستحقات مشروع «{project}» ({workspace}).",
 remaining: "المتبقي: {amount}",
 dueDate: "تاريخ الاستحقاق: {date}",
 thanks: "شكراً لتعاونكم.",
 },
 invoiceShare: {
 greeting: "أهلاً {name}،",
 body: "مرفق لحضرتك الفاتورة رقم «{invoice}» من {workspace}.",
 amount: "المبلغ المستحق: {amount}",
 dueDate: "تاريخ الاستحقاق: {date}",
 paymentMethod: "طرق الدفع المتاحة: {details}",
 viewLink: "عرض الفاتورة وتفاصيل الدفع:\n{url}",
 thanks: "شكراً لتعاملكم معنا.",
 },
 },
} as const;

export default whatsapp;
