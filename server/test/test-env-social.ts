/** Ambiente do processo de teste social: banco PRÓPRIO. */
process.env.DATABASE_URL =
  "postgres://harcal:harcal_dev_local@localhost:5432/harcal_test_social";
process.env.JWT_SECRET = "segredo-de-teste";
process.env.NODE_ENV = "test";
