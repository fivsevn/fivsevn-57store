"""Verify the FS-57 terminal and independent modules without live services."""
import json
from pathlib import Path
import sys
import unittest
from urllib.parse import urlsplit
from xml.etree import ElementTree

from bs4 import BeautifulSoup
from PIL import Image

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from build import build, SITE_URL
from check import check
import test_build as fixtures


class SiteModuleTests(unittest.TestCase):
    def setUp(self):
        self.fixture=fixtures.BuildTests()
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        self.root=self.fixture.root

    def page(self,route):
        return BeautifulSoup((self.root/'_site'/route/'index.html').read_text(),'html.parser')

    def test_homepage_has_the_fs57_terminal_and_its_local_records(self):
        build(self.root,base_path='/preview');check(self.root,base_path='/preview')
        entrance=self.page('')
        self.assertEqual(entrance.title.get_text(),'五月七日便利店 · 57store')
        self.assertEqual(entrance.select_one('link[rel=canonical]')['href'],SITE_URL+'/')
        self.assertIsNotNone(entrance.select_one('canvas#display'))
        self.assertEqual(urlsplit(entrance.select_one('script[src]')['src']).path,'/preview/store/terminal.js')
        self.assertEqual(json.loads(entrance.select_one('#persistence').string),json.loads((self.root/'store/persistence.json').read_text()))
        self.assertEqual([a['href'] for a in entrance.select('noscript a')],['/preview/sys/','/preview/cctv/','/preview/receipt/'])
        self.assertEqual([urlsplit(a['href']).path for a in entrance.select('link[rel=stylesheet]')],['/preview/store/style.css'])
        self.assertEqual(entrance.select_one('meta[name=theme-color]')['content'],'#020404')

    def test_receipt_keeps_the_old_content(self):
        build(self.root,base_path='/preview')
        ticket=self.page('receipt')
        self.assertEqual(ticket.select_one('link[rel=canonical]')['href'],SITE_URL+'/receipt/')
        self.assertTrue(ticket.select_one('.wp-site-blocks'))
        self.assertIn('receipt printer: warming up…',ticket.get_text())
        self.assertEqual(len(ticket.select('[data-store-stat]')),2)
        returning=ticket.select_one('a.receipt-store-return')
        self.assertEqual(returning['href'],'/preview/')
        self.assertTrue(returning.parent.get_text().startswith('// store.rs'))
        self.assertLess(str(ticket).index('receipt-store-return'),str(ticket).index('receipt printer:'))
        self.assertFalse(returning.find_parent(class_='has-border-color'))
        sitemap=ElementTree.parse(self.root/'_site/sitemap.xml')
        self.assertIn(SITE_URL+'/receipt/',[node.text for node in sitemap.findall('{*}url/{*}loc')])

    def test_street_and_entrance_share_the_project_prefix(self):
        build(self.root,base_path='/preview')
        street=self.page('street')
        self.assertEqual(street.select_one('a.return-store')['href'],'/preview/')
        self.assertEqual(street.select_one('link[rel=canonical]')['href'],SITE_URL+'/street/')
        self.assertEqual([urlsplit(a['href']).path for a in street.select('link[rel=stylesheet]')],['/preview/street/style.css'])
        self.assertEqual(len(street.select('svg.bookshop')),1)
        self.assertIsNotNone(street.select_one('svg.bookshop .shop-sign[aria-label="book"]'))
        self.assertFalse(street.select('details, #bookseller'))
        self.assertEqual(street.select_one('image#store-threshold')['href'],'/preview/store/assets/room-5a2f0073c51e.png')
        self.assertFalse(street.select('.wp-site-blocks, .store-terminal-header, script[src]'))
        sitemap=ElementTree.parse(self.root/'_site/sitemap.xml')
        self.assertIn(SITE_URL+'/street/',[node.text for node in sitemap.findall('{*}url/{*}loc')])

    def test_module_resources_ship_without_source_templates_or_renderers(self):
        build(self.root)
        site=self.root/'_site'
        self.assertTrue((site/'receipt/style.css').is_file())
        self.assertTrue((site/'cache/reveal.js').is_file())
        self.assertTrue((site/'fragment/assets/avatar202603fragment169.webp').is_file())
        self.assertTrue((site/'cache/assets/avatar202511nvesvif512.png').is_file())
        self.assertTrue((site/'receipt/assets/icons/facebook.png').is_file())
        for retired in ('site-assets/home.css','site-assets/cache.css','site-assets/cache.js','site-assets/fragment.css'):
            self.assertFalse((site/retired).exists(),retired)
        self.assertFalse((self.root/'templates/home.html').exists())
        self.assertEqual({p.name for p in (self.root/'templates').iterdir()},{'frame.html','terminal-header.html'})
        self.assertFalse(list(site.rglob('*.py')))
        self.assertFalse((site/'store/page.html').exists())
        self.assertFalse((site/'store/visit.js').exists())
        self.assertFalse((site/'street/page.html').exists())
        self.assertFalse((site/'sys/card.html').exists())
        self.assertFalse((site/'receipt/page.html').exists())

    def test_terminals_offer_only_english_session_exit_in_the_existing_header(self):
        build(self.root,base_path='/preview')
        for route in ('sys','sys/page/2','sys/sys-0','cctv','cctv/first'):
            with self.subTest(route=route):
                header=self.page(route).select_one('.store-terminal-header')
                session=header.select_one('.store-session')
                self.assertEqual(session.get_text(' ',strip=True),'SESSION: [ EXIT ]')
                self.assertEqual(session.a['href'],'/preview/')
                self.assertEqual([a.get('href') for a in header.select('a[href*="receipt"]')],[])
                self.assertEqual(len(header.select('a[href="/preview/"]')),1)

    def test_invalid_street_threshold_fails_before_replacing_the_previous_build(self):
        build(self.root)
        previous=(self.root/'_site/build-receipt.json').read_bytes()
        path=self.root/self.page('street').select_one('image#store-threshold')['href'].lstrip('/')
        data=path.read_bytes()
        path.unlink()
        with self.assertRaisesRegex(ValueError,'Missing store image'):build(self.root)
        self.assertEqual((self.root/'_site/build-receipt.json').read_bytes(),previous)
        path.write_bytes(data+b'changed')
        with self.assertRaisesRegex(ValueError,'Store image and filename disagree'):build(self.root)
        self.assertEqual((self.root/'_site/build-receipt.json').read_bytes(),previous)

    def test_street_threshold_keeps_the_original_still(self):
        (self.root/'store/scene.py').write_text('raise AssertionError("Model code is not a runtime asset")\n')
        build(self.root,base_path='/preview')
        img=self.page('street').select_one('image#store-threshold')
        self.assertEqual((img['width'],img['height']),('672','1708'))
        asset=img['href'].removeprefix('/preview/')
        output=self.root/'_site'/asset
        self.assertEqual(output.read_bytes(),(self.root/asset).read_bytes())
        with Image.open(output) as room:
            self.assertEqual(room.size,(672,1708))
            self.assertEqual(room.n_frames,1)

    def test_source_module_directories_cannot_be_replaced_by_a_build(self):
        for module in ('store','street','receipt'):
            with self.subTest(module=module):
                with self.assertRaisesRegex(ValueError,'source directory'):build(self.root,output=self.root/module)
                self.assertTrue((self.root/module/'page.html').is_file())


if __name__=='__main__':unittest.main()
