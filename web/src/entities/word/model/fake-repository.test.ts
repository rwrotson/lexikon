import { createFakeWordRepository, describeWordRepositoryContract } from '../testing';

describeWordRepositoryContract('Fake repository', () => createFakeWordRepository());
