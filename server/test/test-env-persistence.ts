/** Ambiente do processo de teste de persistência: banco PRÓPRIO. */
process.env.DATABASE_URL =
  "postgres://harcal:harcal_dev_local@localhost:5432/harcal_test_persistence";
process.env.JWT_SECRET = "segredo-de-teste";
process.env.NODE_ENV = "test";
