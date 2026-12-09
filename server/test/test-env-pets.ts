/** Ambiente do processo de teste de pets: banco PRÓPRIO (arquivos de
 * teste rodam em paralelo e não podem apagar dados uns dos outros). */
process.env.DATABASE_URL =
  "postgres://harcal:harcal_dev_local@localhost:5432/harcal_test_pets";
process.env.JWT_SECRET = "segredo-de-teste";
process.env.NODE_ENV = "test";
