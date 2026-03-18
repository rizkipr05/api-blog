# Travel Blog Site API Server

![version](https://img.shields.io/badge/version-1.0.0-blue.svg)
![license](https://img.shields.io/badge/license-ISC-green.svg)

This is the backend API server for a Travel Blog Site, providing a complete RESTful API to manage users, blogs, categories, comments, and reactions. This project is built using modern Node.js tools, adhering to best practices in API validations, authentication, and secure database interactions.

---

## 🛠️ Tech Stack

This project is built using the following technologies:

- **Runtime Environment:** [Node.js](https://nodejs.org/en/)
- **Language:** [TypeScript](https://www.typescriptlang.org/) for static typing
- **Web Framework:** [Express.js](https://expressjs.com/) for handling routing and HTTP requests
- **Database:** [MySQL](https://www.mysql.com/) with `mysql2` driver (`mysql2/promise` used via connection pools)
- **Authentication & Security:**
  - Token-based Authentication (`rand-token`)
  - Password Hashing using `bcrypt`
- **Validation:** [Ajv](https://ajv.js.org/) for robust JSON Schema validation (Inputs directly validated against predefined schemas)
- **Logging:** [Winston](https://github.com/winstonjs/winston) for structured server logging
- **API Spec & Testing:** OpenAPI 3.0 specification (`api_spec.yaml`) and Bruno/Postman Collections included for API testing.

---

## ✨ Key Features

- **User Management**: Register, login, update profiles, upload profile images, and secure logout logic. Passwords are securely hashed.
- **Blog Management**: Users can read, create, update, and delete travel blog posts. Supports tracking cities, categories, and custom series parameters.
- **Interactions**: Users can leave nested comments on blogs or apply unique scalable reactions (handled preventing duplicate reactions). 
- **Media Uploads**: Basic media file handling (PNG, JPEG, GIF) for user profile avatars and blog hero images.
- **Robust Validations**: Comprehensive and customized schema validation. Strict adherence to predictable JSON error mapping format `{"error": "message"}` explicitly defining `400`, `401`, `403`, and `404` errors precisely.
- **Advanced Search & Filter**: Powerful paginated blog retrieval supporting filters by tags (categories, cities), author, search query, and sorting algorithms (alphabetical, dates, reactions count).

---

## 🚀 Getting Started (Running Locally)

### Prerequisites
- Node.js (v18+ recommended)
- MySQL Server (run locally or remotely)
- phpMyAdmin (optional, for easy database management)

### 1. Installation

Clone this repository and install dependencies using `npm`.

```bash
git clone https://github.com/rizkipr05/api-blog.git
cd api-blog
npm install
```

### 2. Environment Variables (`.env`)

Create a `.env` file in the root directory. You can use the provided `example.env` as a base.

```bash
SENG365_MYSQL_HOST=localhost
SENG365_MYSQL_USER=your_db_username
SENG365_MYSQL_PASSWORD=your_db_password
SENG365_MYSQL_DATABASE=travel_blog_db
```

### 3. Database Setup

Ensure you have a MySQL database named exactly as defined in `SENG365_MYSQL_DATABASE` inside your `.env` file. Do not run the init script manually; you can use the built in backdoor testing endpoint `/api/v1/reload` to drop, recreate, and seed the tables from Postman or Bruno.

### 4. Run the Server

Start up the development server using:

```bash
npm run start
```
By default, the server will be accessible on `http://localhost:4941`.

---

## 📄 API Documentation

A full OpenAPI 3.0 specification is available inside the repository as `api_spec.yaml`. You can load this into Swagger UI, Postman, or Bruno to view and test all available endpoints.

A brief overview of Standard HTTP Status Codes used in this API:

| Status Code | Status Message | Description |
|:------------|----------------|-------------|
| **200** | OK | Request completed successfully (e.g. GET resource) |
| **201** | Created | Resources created successfully (e.g. POST new user) |
| **400** | Bad Request | The request failed validation due to client error |
| **401** | Unauthorised | Missing or invalid authorization token/credentials |
| **403** | Forbidden | The user lacks permission for the specific action |
| **404** | Not Found | The requested resource (User, Blog, etc) does not exist |
| **500** | Internal Server Error | Unexpected server runtime exception |

---

## 🧪 Testing

A collection of tests for Postman and Bruno (`/bruno_student_test_suite`) has been included within the repository. To conduct full-scale testing against the API:
1. Fire up the local server first (`npm run start`).
2. Open Bruno / Postman and import the collections.
3. Run the endpoints. *Tip: use the Backdoor APIs `/api/v1/reload` endpoint specifically provided to reset db states between different unit test groups.*

---
*Created as part of a Web Applications/API coursework assignment.*
