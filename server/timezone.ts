// Customers are in India: "today" and dates without a time mean Indian time.
// Imported before anything that creates a Date.
process.env.TZ = 'Asia/Kolkata';
