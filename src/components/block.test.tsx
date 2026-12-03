import { describe, expect, test } from 'vitest';
import { renderToString } from 'react-dom/server';
import Block from './block';
import { EdgeBlockData, EdgeDirectiveContext } from '@/libs/edgeDirective';

function render(data: unknown[]): string {
    return renderToString(<Block data={data as EdgeBlockData[]} context={EdgeDirectiveContext.http} onChange={() => {}} sslLabels={[]} snippetLabels={[]} roleLabels={[]} />);
}

describe('Block', () => {
    test('renders locations with a modifier (= / ^~ / ~), whose header has more values than slots', () => {
        const html = render([['server', [
            ['location', '=', '/pokechamp', [['return', '301', '/pokechamp/']]],
            ['location', '^~', '/pokechamp/', [['proxy_pass', 'http://10.0.1.10:50007']]],
            ['location', '~', '\.php$', [['return', '403']]],
        ]]]);

        expect(html).toContain('= /pokechamp');
        expect(html).toContain('^~ /pokechamp/');
        expect(html).toContain('http://10.0.1.10:50007');
    });
});
