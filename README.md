# ShopEase – E-Commerce Web Application

ShopEase is a full-stack e-commerce web application built with Next.js, React, TypeScript, and PostgreSQL. It provides a shopping experience for customers and a dedicated admin dashboard for managing products and orders.
## live demo:shop-ease-nine-cyan.vercel.app

## Features

### Customer Features
- User registration and login
- Secure password hashing
- Product listing and product details
- Shopping cart and checkout
- order history and detail
- Checkout and order placement
- Order history and order details
- User profile API

### Admin Features
- Admin dashboard with overview and charts
- Create, update, and delete products
- View and manage customer orders
- Inventory management
- AI-powered product content generation
- Persistent AI chat conversations.

### Backend Features
- REST API routes using Next.js
- PostgreSQL database integration
- Prisma ORM
- JWT-based authentication
- Input validation using Zod
- Payment workflows with COD and simulated card payments
- Payment attempt tracking and retry handling.
- Idempotency protection against duplicate requests
- Stock reservations and database transactions.
  ### AI integration
- Gemini API integration.
- Structured AI outputs with Zod validation.
- AI product content generation.
- Database-backed conversation memory.
  ### Deployment
- Neon PostgreSQL.
- Vercel deployment.
- ImageKit image management.
- Git and GitHub.
  
## Tech Stack

| Technology | Purpose |
|---|---|
| Next.js 16 | Full-stack framework |
| React 19 | UI development |
| TypeScript | Type safety |
| Tailwind CSS 4 | Styling |
| PostgreSQL | Database |
| Prisma ORM 7 | Database management |
| JWT | Authentication |
| bcryptjs | Password hashing |
| Zod | Input validation |
| React Hook Form | Form handling |
| Chart.js | Dashboard charts |

## Project Structure

```text
next-shop/
├── app/
│   ├── (authorize)/
│   ├── (shop)/
│   ├── admin/
│   ├── api/
│   ├── lib/
│   ├── orders/
│   └── products/
├── components/
├── contexts/
├── prisma/
├── public/
├── package.json
└── README.md
```

## Getting Started

### 1. Clone the Repository

```bash
git clone -b nextjs-version https://github.com/suhaibyasir1111-cloud/ShopEase-react.git
```

### 2. Navigate to the Project

```bash
cd ShopEase-react
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Configure Environment Variables

Create a `.env` file in the project root for local development. Use a Neon
development branch for `LOCAL_DATABASE_URL`; do not put the production
connection string in your local environment.

```env
LOCAL_DATABASE_URL="your_neon_development_branch_connection_url"
JWT_SECRET="your_secure_secret"
```

The app and Prisma CLI use `LOCAL_DATABASE_URL` outside Vercel, including local
production builds. On Vercel, they use `DATABASE_URL`; configure that variable
in Vercel's environment settings for the intended deployment environment.
Never commit `.env` or share connection strings. Use a separate Neon development
branch so local imports and testing cannot change the live production database.

### Product image uploads

Configure these server-side environment variables to enable admin image uploads:

```env
IMAGEKIT_PUBLIC_KEY="your_imagekit_public_key"
IMAGEKIT_PRIVATE_KEY="your_imagekit_private_key"
IMAGEKIT_URL_ENDPOINT="https://ik.imagekit.io/your_imagekit_id"
IMAGE_CLEANUP_SECRET="a_long_random_secret_for_cleanup_tokens"
UPSTASH_REDIS_REST_URL="https://your-upstash-redis-rest-endpoint"
UPSTASH_REDIS_REST_TOKEN="your-upstash-redis-rest-token"
```

The ImageKit URL endpoint must use HTTPS in production. HTTP is accepted only for
loopback hosts in development. The upload endpoint uses Upstash Redis REST for
a persistent limit of 10 image uploads per admin account per hour. Uploads fail
closed with HTTP 503 when the rate-limit service is missing or unavailable.
Provision an ImageKit account and an Upstash Redis database and REST token before
enabling uploads. Do not expose these values to browser code or commit them to
the repository.

### 5. Run Database Migrations

Local Prisma CLI commands use `LOCAL_DATABASE_URL`. Run local migrations only
against your development database:

```bash
npx prisma migrate deploy
npx prisma generate
```

Production migrations must run as a deliberate release operation in a trusted
deployment or CI environment configured with `VERCEL=1` and the production
`DATABASE_URL` supplied through the platform's secret environment settings.
Review the pending migrations and confirm the target environment before running
`npx prisma migrate deploy` there. Do not copy production credentials into a
local `.env` file or run production migrations from a local development shell.
After migrations complete successfully, proceed with the application deployment.

### 6. Start Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Production Build

```bash
npm run build
npm run start
```

## Future Improvements

- Online payment gateway integration
- Product search and filtering enhancements
- Improved automated testing
- Production deployment

## Author

**Shoaib Yasir**

GitHub: [suhaibyasir1111-cloud](https://github.com/suhaibyasir1111-cloud)
