import { createFakeSessionRepository, describeSessionRepositoryContract } from '../testing';

describeSessionRepositoryContract('Fake repository', () =>
  createFakeSessionRepository({ signedIn: false }),
);
