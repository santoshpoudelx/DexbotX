import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('returns a small public process status', () => {
    const controller = new HealthController();
    const setHeader = jest.fn();
    const response = { setHeader } as never;

    expect(controller.getStatus(response)).toMatchObject({ status: 'ok' });
    expect(setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
  });

  it('returns the same status for HEAD requests', () => {
    const controller = new HealthController();
    const response = { setHeader: jest.fn() } as never;

    expect(controller.headStatus(response)).toMatchObject({ status: 'ok' });
  });
});
